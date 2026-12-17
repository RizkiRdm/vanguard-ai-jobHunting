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
    screenshot: vi.fn(async () => Buffer.from('png')),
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

  it('submits exactly once when approved and skips decide entirely', async () => {
    const { page, clicks } = fakePage();
    const decide = vi.fn(async (): Promise<AiDecision> => {
      throw new Error('decide must not run on an approved submission');
    });

    const outcome = await runApplication(
      makeCtx(page, { approved: true, submitSelector: '#submit' }),
      decide,
    );

    expect(outcome).toEqual({ kind: 'submitted' });
    expect(clicks).toEqual(['#submit']);
    expect(decide).not.toHaveBeenCalled();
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
