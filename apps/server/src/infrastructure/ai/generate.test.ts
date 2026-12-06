import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

const mocks = vi.hoisted(() => ({
  generateText: vi.fn(),
  getModelId: vi.fn((role: string) => `google:${role}`),
  resolveModel: vi.fn((role: string) => ({ modelId: role, provider: 'google' })),
  reserve: vi.fn(async () => true),
  settle: vi.fn(async () => undefined),
  insertValues: vi.fn(),
  getEnv: vi.fn(() => ({ DAILY_TOKEN_BUDGET: 1_000 })),
  retryOptions: undefined as { shouldRetry?: (context: { error: Error }) => boolean } | undefined,
}));

vi.mock('ai', () => ({
  generateText: mocks.generateText,
  Output: { object: (options: unknown) => ({ options }) },
}));

vi.mock('p-retry', () => ({
  default: (fn: () => Promise<unknown>, options: typeof mocks.retryOptions) => {
    mocks.retryOptions = options;
    return fn();
  },
}));

vi.mock('../../config/env.ts', () => ({ getEnv: mocks.getEnv }));
vi.mock('../../lib/db.ts', () => ({
  getDrizzle: () => ({ insert: () => ({ values: mocks.insertValues }) }),
}));
vi.mock('../queue.ts', () => ({
  reserveLlmTokens: mocks.reserve,
  settleLlmTokens: mocks.settle,
}));
vi.mock('./models.ts', () => ({
  getModelId: mocks.getModelId,
  resolveModel: mocks.resolveModel,
}));

import { generateJson } from './generate.ts';

const schema = z.object({ ok: z.boolean() });
const options = { userId: 'user-1', prompt: 'choose', schema } as const;

describe('generateJson', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.generateText.mockResolvedValue({
      output: { ok: true },
      usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
    });
  });

  it('resolves the model for the requested role and logs its id', async () => {
    const result = await generateJson({ ...options, role: 'extraction' });

    expect(result).toEqual({ ok: true });
    expect(mocks.getModelId).toHaveBeenCalledWith('extraction');
    expect(mocks.resolveModel).toHaveBeenCalledWith('extraction');
    expect(mocks.generateText).toHaveBeenCalledWith(
      expect.objectContaining({ model: { modelId: 'extraction', provider: 'google' } }),
    );
    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'google:extraction', total_tokens: 15 }),
    );
  });

  it('keeps the distinct empty-response error and settles tokens', async () => {
    mocks.generateText.mockResolvedValue({ output: undefined, usage: undefined });

    await expect(
      generateJson({ ...options, role: 'decision', schema: schema.optional() }),
    ).rejects.toMatchObject({ code: 'ai_empty_response', status: 502 });
    expect(mocks.settle).toHaveBeenCalledWith('user-1', 4_000, 0);
  });

  it('rejects a schema-invalid response with ai_invalid_response', async () => {
    mocks.generateText.mockResolvedValue({
      output: { unexpected: true },
      usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
    });

    await expect(generateJson({ ...options, role: 'decision' })).rejects.toMatchObject({
      code: 'ai_invalid_response',
      status: 502,
    });
    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'google:decision', total_tokens: 2 }),
    );
  });

  it('retries only transport and provider-capacity failures', async () => {
    await generateJson({ ...options, role: 'decision' });
    const shouldRetry = mocks.retryOptions?.shouldRetry;
    expect(shouldRetry).toBeTypeOf('function');

    const withStatus = (statusCode: number) => Object.assign(new Error('api'), { statusCode });
    expect(shouldRetry?.({ error: withStatus(429) })).toBe(true);
    expect(shouldRetry?.({ error: withStatus(503) })).toBe(true);
    expect(shouldRetry?.({ error: withStatus(400) })).toBe(false);
    expect(shouldRetry?.({ error: new TypeError('network') })).toBe(true);
    expect(shouldRetry?.({ error: new Error('other') })).toBe(false);
  });

  it('retries with real p-retry and charges the failed attempt', async () => {
    vi.resetModules();
    vi.doUnmock('p-retry');
    const { generateJson: realGenerateJson } = await import('./generate.ts');

    const rateLimited = Object.assign(new Error('rate limited'), { statusCode: 429 });
    mocks.generateText.mockRejectedValueOnce(rateLimited).mockResolvedValueOnce({
      output: { ok: true },
      usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
    });

    const result = await realGenerateJson({ ...options, role: 'decision' });

    expect(result).toEqual({ ok: true });
    expect(mocks.generateText).toHaveBeenCalledTimes(2);
    // 15 measured tokens plus one failed attempt's 4_000-token reservation.
    expect(mocks.settle).toHaveBeenCalledWith('user-1', 4_000, 4_015);
    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ total_tokens: 4_015 }),
    );
  });
});
