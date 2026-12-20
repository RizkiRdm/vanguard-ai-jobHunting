import type { Page } from 'playwright';
import { generateJson } from '../ai/generate.ts';
import { type AiDecision, AGENT_SYSTEM_PROMPT } from '../ai/prompts.ts';
import { logger } from '../../lib/logger.ts';

export type ApplicationOutcome =
  | { kind: 'awaiting_approval'; submitSelector: string; reason: string }
  | { kind: 'awaiting_input'; reason: string }
  | { kind: 'submitted' }
  | { kind: 'failed'; reason: string };

export interface ApplicationContext {
  page: Page;
  userId: string;
  url: string;
  goal: string;
  resume: { name: string; buffer: Buffer } | null;
  /** True when the user has already confirmed this specific submission. */
  approved: boolean;
  /** Selector captured when approval was requested. */
  submitSelector?: string | null;
  /** Throws when the worker lost the lease or the task was cancelled. */
  assertOwnership?: () => void;
  maxSteps?: number;
}

interface HistoryEntry {
  step: number;
  action: string;
  selector?: string;
  thought?: string;
}

const MAX_STEPS = 12;

/** True when the selector resolves to a submit-like control in the live DOM. */
async function isSubmitTarget(page: Page, selector: string): Promise<boolean> {
  if (!selector || typeof page.evaluate !== 'function') return false;
  try {
    return await page.evaluate((sel: string) => {
      const el = document.querySelector(sel);
      if (!el) return false;
      const type = (el.getAttribute('type') ?? '').toLowerCase();
      if (type === 'submit') return true;
      if (el.tagName === 'BUTTON' && type !== 'button' && type !== 'reset') {
        return !!el.closest('form');
      }
      return /^(submit|send application|submit application|apply)$/i.test(
        (el.textContent ?? '').trim(),
      );
    }, selector);
  } catch {
    return false;
  }
}

export interface DecideInput {
  prompt: string;
  userId: string;
  imageBase64: string;
}
/** Produces the next page decision; tests inject a fake, production uses generateJson. */
export type Decide = (input: DecideInput) => Promise<AiDecision>;

const defaultDecide: Decide = (input) =>
  generateJson({
    role: 'decision',
    prompt: input.prompt,
    userId: input.userId,
    imageBase64: input.imageBase64,
    system: AGENT_SYSTEM_PROMPT,
  });

/**
 * Fills a job application form.
 *
 * The agent never submits on its own: when the form is ready it returns
 * `awaiting_approval` and the task is parked until the user confirms. Only a
 * task that was explicitly approved (and carries the captured submit selector)
 * reaches the actual submit click.
 */
export async function runApplication(
  ctx: ApplicationContext,
  decide: Decide = defaultDecide,
): Promise<ApplicationOutcome> {
  const maxSteps = ctx.maxSteps ?? MAX_STEPS;
  const history: HistoryEntry[] = [];

  try {
    await ctx.page.goto(ctx.url, { waitUntil: 'domcontentloaded' });
  } catch (error) {
    return {
      kind: 'failed',
      reason: `Could not open the job page: ${error instanceof Error ? error.message : 'unknown error'}`,
    };
  }

  // --- approval gate: submission is only permitted when the task carries a
  // persisted approval record (approved_at set by the user). The agent must
  // not be able to submit by any browser action without this gate.
  const approvalGranted = ctx.approved && !!ctx.submitSelector;

  for (let step = 0; step < maxSteps; step += 1) {
    const screenshot = await ctx.page.screenshot({ type: 'png' });

    const prompt = [
      `Goal: ${ctx.goal}`,
      `Step: ${step + 1} of ${maxSteps}`,
      `Recent actions: ${JSON.stringify(history.slice(-5))}`,
      'What is the next action?',
    ].join('\n');

    let decision: AiDecision;
    try {
      decision = await decide({
        prompt,
        userId: ctx.userId,
        imageBase64: screenshot.toString('base64'),
      });
    } catch (error) {
      return {
        kind: 'failed',
        reason: error instanceof Error ? error.message : 'AI decision failed',
      };
    }

    logger.info('ai_decision', {
      userId: ctx.userId,
      step,
      action: decision.action,
      selector: decision.selector,
    });

    history.push({
      step,
      action: decision.action,
      selector: decision.selector,
      thought: decision.thought,
    });

    // Lease/cancel check before any side effect; its error propagates so the
    // worker skips finish/retry for a task it no longer owns.
    ctx.assertOwnership?.();

    try {
      switch (decision.action) {
        case 'click': {
          const sel = decision.selector ?? '';
          const isCaptured = !!ctx.submitSelector && sel === ctx.submitSelector;
          if (isCaptured && !approvalGranted) {
            return {
              kind: 'failed',
              reason: 'Submission blocked: human approval required for this action.',
            };
          }
          if (isCaptured || (await isSubmitTarget(ctx.page, sel))) {
            if (approvalGranted && isCaptured) {
              await ctx.page.click(sel, { timeout: 10_000 });
              return { kind: 'submitted' };
            }
            return {
              kind: 'awaiting_approval',
              submitSelector: sel,
              reason: approvalGranted
                ? 'Submit button changed since approval. Please review the updated form.'
                : 'The application form is ready to submit and needs your approval.',
            };
          }
          await ctx.page.click(sel, { timeout: 10_000 });
          break;
        }
        case 'fill':
          await ctx.page.fill(decision.selector ?? '', decision.value ?? '', { timeout: 10_000 });
          break;
        case 'select':
          await ctx.page.selectOption(decision.selector ?? '', decision.value ?? '', {
            timeout: 10_000,
          });
          break;
        case 'upload': {
          if (!ctx.resume) {
            return { kind: 'failed', reason: 'The form asks for a resume but none is uploaded.' };
          }
          await ctx.page.setInputFiles(decision.selector ?? '', {
            name: ctx.resume.name,
            mimeType: 'application/pdf',
            buffer: ctx.resume.buffer,
          });
          break;
        }
        case 'ready_to_submit': {
          if (!decision.selector) {
            return {
              kind: 'failed',
              reason: 'AI reported the form was ready but gave no submit button.',
            };
          }
          if (approvalGranted) {
            if (decision.selector !== ctx.submitSelector) {
              return {
                kind: 'awaiting_approval',
                submitSelector: decision.selector,
                reason:
                  'Form structure or submit button changed since approval. Please review the updated form.',
              };
            }
            await ctx.page.click(decision.selector, { timeout: 15_000 });
            return { kind: 'submitted' };
          }
          return {
            kind: 'awaiting_approval',
            submitSelector: decision.selector,
            reason: decision.thought ?? 'The application form is filled and ready to submit.',
          };
        }
        case 'await_user':
          return {
            kind: 'awaiting_input',
            reason: decision.reason ?? decision.thought ?? 'More information is needed.',
          };
        case 'fail':
          return { kind: 'failed', reason: decision.reason ?? 'The agent stopped.' };
      }
    } catch (error) {
      return {
        kind: 'failed',
        reason: `Action "${decision.action}" failed: ${error instanceof Error ? error.message : 'unknown error'}`,
      };
    }
  }

  return { kind: 'failed', reason: 'Maximum number of steps reached.' };
}
