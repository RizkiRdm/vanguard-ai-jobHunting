import { beforeEach, describe, expect, it, vi } from 'vitest';

const { launch, newContext, page } = vi.hoisted(() => {
  const page = { route: vi.fn(async () => undefined) };
  const newContext = vi.fn(async () => ({
    setDefaultTimeout: vi.fn(),
    newPage: vi.fn(async () => page),
    close: vi.fn(async () => undefined),
  }));
  const launch = vi.fn(async () => ({
    newContext,
    close: vi.fn(async () => undefined),
  }));
  return { launch, newContext, page };
});

vi.mock('playwright', () => ({ chromium: { launch } }));
vi.mock('../../config/env.ts', () => ({
  getEnv: () => ({ BROWSER_HEADLESS: true, BROWSER_TIMEOUT_MS: 1000 }),
}));

import { openSession } from './session.ts';

describe('openSession', () => {
  beforeEach(() => {
    newContext.mockClear();
    page.route.mockClear();
  });

  it('keeps TLS verification enabled', async () => {
    const session = await openSession('user-1');
    await session.close();

    expect(newContext).toHaveBeenCalledWith(expect.objectContaining({ ignoreHTTPSErrors: false }));
  });

  it('installs the SSRF destination guard on the page', async () => {
    await openSession('user-1');

    expect(page.route).toHaveBeenCalledWith('**/*', expect.any(Function));
  });
});
