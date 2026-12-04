import { beforeEach, describe, expect, it, vi } from 'vitest';

const { launch, newContext } = vi.hoisted(() => {
  const newContext = vi.fn(async () => ({
    setDefaultTimeout: vi.fn(),
    newPage: vi.fn(async () => ({})),
    close: vi.fn(async () => undefined),
  }));
  const launch = vi.fn(async () => ({
    newContext,
    close: vi.fn(async () => undefined),
  }));
  return { launch, newContext };
});

vi.mock('playwright', () => ({ chromium: { launch } }));
vi.mock('../../config/env.ts', () => ({
  getEnv: () => ({ BROWSER_HEADLESS: true, BROWSER_TIMEOUT_MS: 1000 }),
}));

import { openSession } from './session.ts';

describe('openSession', () => {
  beforeEach(() => {
    newContext.mockClear();
  });

  it('passes ignoreHTTPSErrors when requested', async () => {
    const session = await openSession('user-1', { ignoreHTTPSErrors: true });
    await session.close();

    expect(newContext).toHaveBeenCalledWith(expect.objectContaining({ ignoreHTTPSErrors: true }));
  });

  it('defaults ignoreHTTPSErrors to false', async () => {
    const session = await openSession('user-1');
    await session.close();

    expect(newContext).toHaveBeenCalledWith(expect.objectContaining({ ignoreHTTPSErrors: false }));
  });
});
