import { describe, expect, it, vi } from 'vitest';
import type { Page } from 'playwright';

const mocks = vi.hoisted(() => ({ generateJson: vi.fn() }));

vi.mock('../ai/generate.ts', () => ({ generateJson: mocks.generateJson }));
import type { AiDecision } from '../ai/prompts.ts';
import { runApplication, type ApplicationContext } from './application.ts';

function fakePage() {
  const clicks: string[] = [];
  const page = {
    goto: vi.fn(async () => undefined),
    click: vi.fn(async (selector: string) => {
      clicks.push(selector);
    }),
    fill: vi.fn(async () => undefined),
    selectOption: vi.fn(async () => undefined),
    setInputFiles: vi.fn(async () => undefined),
    screenshot: vi.fn(async () => Buffer.from('png')),
    // '#real-submit' stands in for a DOM submit control under another selector.
    evaluate: vi.fn(async (_fn: unknown, selector?: string) => selector === '#real-submit'),
  };
  return { page: page as unknown as Page, clicks };
}

function makeCtx(page: Page, over: Partial<ApplicationContext> = {}): ApplicationContext {
  return {
    page,
    userId: 'user-1',
    url: 'https://jobs.example/apply',
    goal: 'apply for the role',
    resume: null,
    approved: false,
    submitSelector: null,
    ...over,
  };
}

describe('runApplication approval gate', () => {
  it('parks at awaiting_approval and never clicks submit when unapproved', async () => {
    const { page, clicks } = fakePage();
    const decide = vi.fn(async (): Promise<AiDecision> => ({
      action: 'ready_to_submit',
      selector: '#submit',
      thought: 'form filled',
    }));

    const outcome = await runApplication(makeCtx(page), decide);

    expect(outcome).toEqual({
      kind: 'awaiting_approval',
      submitSelector: '#submit',
      reason: 'form filled',
    });
    expect(clicks).not.toContain('#submit');
    expect(decide).toHaveBeenCalled();
  });

  it('refills form and submits when approved and form reaches ready_to_submit with matching selector', async () => {
    const { page, clicks } = fakePage();
    let step = 0;
    const decide = vi.fn(async (): Promise<AiDecision> => {
      step += 1;
      if (step === 1) {
        return { action: 'fill', selector: '#name', value: 'Jane Doe' };
      }
      return { action: 'ready_to_submit', selector: '#submit', thought: 'form refilled' };
    });

    const outcome = await runApplication(
      makeCtx(page, { approved: true, submitSelector: '#submit' }),
      decide,
    );

    expect(outcome).toEqual({ kind: 'submitted' });
    expect(clicks).toEqual(['#submit']);
    expect(decide).toHaveBeenCalledTimes(2);
  });

  it('parks for re-approval if submit selector changed on approved resume', async () => {
    const { page, clicks } = fakePage();
    const decide = vi.fn(async (): Promise<AiDecision> => ({
      action: 'ready_to_submit',
      selector: '#new-submit-btn',
      thought: 'form refilled',
    }));

    const outcome = await runApplication(
      makeCtx(page, { approved: true, submitSelector: '#old-submit-btn' }),
      decide,
    );

    expect(outcome).toEqual({
      kind: 'awaiting_approval',
      submitSelector: '#new-submit-btn',
      reason:
        'Form structure or submit button changed since approval. Please review the updated form.',
    });
    expect(clicks).toEqual([]);
  });

  it('stops for user input without submitting if required fields are missing on approved resume', async () => {
    const { page, clicks } = fakePage();
    const decide = vi.fn(async (): Promise<AiDecision> => ({
      action: 'await_user',
      reason: 'Please enter portfolio URL',
    }));

    const outcome = await runApplication(
      makeCtx(page, { approved: true, submitSelector: '#submit' }),
      decide,
    );

    expect(outcome).toEqual({ kind: 'awaiting_input', reason: 'Please enter portfolio URL' });
    expect(clicks).toEqual([]);
  });

  it('runs the default agent loop in decision mode', async () => {
    const { page } = fakePage();
    mocks.generateJson.mockResolvedValue({ action: 'await_user', reason: 'visa status?' });

    const outcome = await runApplication(makeCtx(page));

    expect(outcome).toEqual({ kind: 'awaiting_input', reason: 'visa status?' });
    expect(mocks.generateJson).toHaveBeenCalledWith(expect.objectContaining({ role: 'decision' }));
  });

  it('stops for user input without clicking anything', async () => {
    const { page, clicks } = fakePage();
    const decide = vi.fn(async (): Promise<AiDecision> => ({
      action: 'await_user',
      reason: 'visa status?',
    }));

    const outcome = await runApplication(makeCtx(page), decide);

    expect(outcome).toEqual({ kind: 'awaiting_input', reason: 'visa status?' });
    expect(clicks).toEqual([]);
  });

  it('blocks a click on the submit selector when approval is missing', async () => {
    const { page, clicks } = fakePage();
    const decide = vi.fn(async (): Promise<AiDecision> => ({
      action: 'click',
      selector: '#submit',
    }));

    const outcome = await runApplication(makeCtx(page, { submitSelector: '#submit' }), decide);

    expect(outcome).toEqual({
      kind: 'failed',
      reason: 'Submission blocked: human approval required for this action.',
    });
    expect(clicks).toEqual([]);
  });

  it('blocks a submit-like click under a different selector without approval', async () => {
    const { page, clicks } = fakePage();
    const decide = vi.fn(async (): Promise<AiDecision> => ({
      action: 'click',
      selector: '#real-submit',
    }));

    const outcome = await runApplication(makeCtx(page), decide);

    expect(outcome).toEqual({
      kind: 'awaiting_approval',
      submitSelector: '#real-submit',
      reason: expect.stringContaining('approval'),
    });
    expect(clicks).toEqual([]);
  });

  it('parks a submit-like click under a new selector even when approved for another', async () => {
    const { page, clicks } = fakePage();
    const decide = vi.fn(async (): Promise<AiDecision> => ({
      action: 'click',
      selector: '#real-submit',
    }));

    const outcome = await runApplication(
      makeCtx(page, { approved: true, submitSelector: '#captured' }),
      decide,
    );

    expect(outcome).toEqual({
      kind: 'awaiting_approval',
      submitSelector: '#real-submit',
      reason: expect.stringContaining('changed'),
    });
    expect(clicks).toEqual([]);
  });

  it('submits on the approved captured selector click', async () => {
    const { page, clicks } = fakePage();
    const decide = vi.fn(async (): Promise<AiDecision> => ({
      action: 'click',
      selector: '#submit',
    }));

    const outcome = await runApplication(
      makeCtx(page, { approved: true, submitSelector: '#submit' }),
      decide,
    );

    expect(outcome).toEqual({ kind: 'submitted' });
    expect(clicks).toEqual(['#submit']);
  });

  it('propagates lease loss before the next browser action', async () => {
    const { page, clicks } = fakePage();
    let checks = 0;
    const assertOwnership = () => {
      checks += 1;
      if (checks > 1) throw new Error('lease lost');
    };
    const decisions: AiDecision[] = [
      { action: 'fill', selector: '#name', value: 'Ada' },
      { action: 'click', selector: '#other' },
    ];
    const decide = vi.fn(async (): Promise<AiDecision> => decisions.shift() ?? decisions[0]!);

    await expect(runApplication(makeCtx(page, { assertOwnership }), decide)).rejects.toThrow(
      'lease lost',
    );
    expect(clicks).toEqual([]);
  });

  it('allows a click on a different selector without approval', async () => {
    const { page, clicks } = fakePage();
    const decide = vi.fn(async (): Promise<AiDecision> => ({
      action: 'click',
      selector: '#other',
    }));

    const outcome = await runApplication(makeCtx(page), decide);

    expect(outcome).not.toEqual(expect.objectContaining({ kind: 'submitted' }));
    expect(clicks).toContain('#other');
  });
});
