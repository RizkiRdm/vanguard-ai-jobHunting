import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  generateText: vi.fn(),
  getModelId: vi.fn((role: string) => `google:${role}`),
  resolveModelById: vi.fn((modelId: string) => ({ modelId, provider: 'google' })),
  getFallbackModelId: vi.fn(() => undefined as string | undefined),
  reserve: vi.fn(async () => true),
  settle: vi.fn(async () => undefined),
  insertValues: vi.fn(),
  getEnv: vi.fn(() => ({ DAILY_TOKEN_BUDGET: 1_000 })),
  logError: vi.fn(),
  retryOptions: undefined as { shouldRetry?: (context: { error: Error }) => boolean } | undefined,
}));

vi.mock('ai', () => {
  class NoObjectGeneratedError extends Error {
    finishReason = 'unknown';
    text = 'RAW_MODEL_TEXT';
    constructor(message = 'no object') {
      super(message);
      this.name = 'AI_NoObjectGeneratedError';
    }
    static isInstance(error: unknown): error is NoObjectGeneratedError {
      return error instanceof NoObjectGeneratedError;
    }
  }
  class NoOutputGeneratedError extends Error {
    constructor(message = 'no output') {
      super(message);
      this.name = 'AI_NoOutputGeneratedError';
    }
    static isInstance(error: unknown): error is NoOutputGeneratedError {
      return error instanceof NoOutputGeneratedError;
    }
  }
  return {
    generateText: mocks.generateText,
    Output: { object: (options: unknown) => ({ options }) },
    NoObjectGeneratedError,
    NoOutputGeneratedError,
  };
});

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
  resolveModelById: mocks.resolveModelById,
  getFallbackModelId: mocks.getFallbackModelId,
}));
vi.mock('../../lib/logger.ts', () => ({
  logger: { error: mocks.logError, info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));

import { NoObjectGeneratedError, NoOutputGeneratedError } from 'ai';
import { generateJson } from './generate.ts';
import { AiDecision, ResumeProfileExtraction } from './prompts.ts';

const base = { userId: 'user-1', prompt: 'choose' } as const;
const usage = { inputTokens: 10, outputTokens: 5, totalTokens: 15 };
const decisionPayload = { action: 'click', selector: '#go' };
const extractionPayload = { full_name: 'Ada Lovelace' };
// Real SDK ctor requires these; the mocked class ignores them at runtime.
const noObjectArgs = {
  response: { id: 'resp-1', timestamp: new Date(), modelId: 'google:decision' },
  usage: {
    inputTokens: 0,
    inputTokenDetails: { noCacheTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    outputTokens: 0,
    outputTokenDetails: { textTokens: 0, reasoningTokens: 0 },
    totalTokens: 0,
  },
  finishReason: 'stop' as const,
};
const schemaOfCall = (callIndex = 0) =>
  (mocks.generateText.mock.calls[callIndex]?.[0] as { output: { options: { schema: unknown } } })
    .output.options.schema;

describe('generateJson', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getFallbackModelId.mockReturnValue(undefined);
    mocks.generateText.mockResolvedValue({ output: decisionPayload, usage });
  });

  it('resolves the extraction model and returns the extraction contract', async () => {
    mocks.generateText.mockResolvedValue({ output: extractionPayload, usage });

    const result = await generateJson({ ...base, role: 'extraction' });

    expect(result).toEqual(extractionPayload);
    expect(mocks.getModelId).toHaveBeenCalledWith('extraction');
    expect(mocks.resolveModelById).toHaveBeenCalledWith('google:extraction');
    expect(schemaOfCall()).toBe(ResumeProfileExtraction);
    expect(mocks.generateText).toHaveBeenCalledWith(
      expect.objectContaining({ model: { modelId: 'google:extraction', provider: 'google' } }),
    );
    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'google:extraction', total_tokens: 15 }),
    );
  });

  it('sends the decision model and decision contract — not the extraction ones', async () => {
    const result = await generateJson({ ...base, role: 'decision' });

    expect(result).toEqual(decisionPayload);
    expect(mocks.resolveModelById).toHaveBeenCalledWith('google:decision');
    expect(schemaOfCall()).toBe(AiDecision);
    expect(mocks.generateText).toHaveBeenCalledWith(
      expect.objectContaining({ model: { modelId: 'google:decision', provider: 'google' } }),
    );
  });

  it('never parses a decision response with the extraction contract, even if a caller passes one', async () => {
    mocks.generateText.mockResolvedValue({ output: extractionPayload, usage });

    await expect(
      generateJson({ ...base, role: 'decision', schema: ResumeProfileExtraction } as never),
    ).rejects.toMatchObject({ code: 'ai_invalid_response' });
    expect(schemaOfCall()).toBe(AiDecision);
  });

  it('rejects an invalid extraction payload with ai_invalid_response', async () => {
    mocks.generateText.mockResolvedValue({ output: { full_name: 123 }, usage });

    await expect(generateJson({ ...base, role: 'extraction' })).rejects.toMatchObject({
      code: 'ai_invalid_response',
      status: 502,
    });
    expect(mocks.logError).toHaveBeenCalledWith(
      'ai_invalid_response',
      expect.objectContaining({ role: 'extraction', modelId: 'google:extraction' }),
    );
  });

  it('logs the requested role and resolved model on an invalid response', async () => {
    mocks.generateText.mockResolvedValue({
      output: { unexpected: true },
      usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
    });

    await expect(generateJson({ ...base, role: 'decision' })).rejects.toMatchObject({
      code: 'ai_invalid_response',
    });
    expect(mocks.logError).toHaveBeenCalledWith(
      'ai_invalid_response',
      expect.objectContaining({ role: 'decision', modelId: 'google:decision' }),
    );
  });

  it('maps a malformed provider response to ai_invalid_response without logging raw model text', async () => {
    mocks.generateText.mockRejectedValue(new NoObjectGeneratedError(noObjectArgs));

    await expect(generateJson({ ...base, role: 'decision' })).rejects.toMatchObject({
      code: 'ai_invalid_response',
      status: 502,
    });
    expect(mocks.logError).toHaveBeenCalledWith(
      'ai_invalid_response',
      expect.objectContaining({ role: 'decision', modelId: 'google:decision' }),
    );
    expect(JSON.stringify(mocks.logError.mock.calls)).not.toContain('RAW_MODEL_TEXT');
  });

  it('maps a missing provider output to ai_empty_response', async () => {
    mocks.generateText.mockResolvedValue({
      get output() {
        throw new NoOutputGeneratedError();
      },
      usage,
    });

    await expect(generateJson({ ...base, role: 'decision' })).rejects.toMatchObject({
      code: 'ai_empty_response',
      status: 502,
    });
  });

  it('logs the requested role and resolved model on a provider failure', async () => {
    mocks.generateText.mockRejectedValue(
      Object.assign(new Error('bad request'), { statusCode: 400 }),
    );

    await expect(generateJson({ ...base, role: 'decision' })).rejects.toMatchObject({
      code: 'ai_unavailable',
    });
    expect(mocks.logError).toHaveBeenCalledWith(
      'ai_request_failed',
      expect.objectContaining({ role: 'decision', modelId: 'google:decision' }),
    );
  });

  it('keeps the distinct empty-response error and settles tokens', async () => {
    mocks.generateText.mockResolvedValue({ output: undefined, usage: undefined });

    await expect(generateJson({ ...base, role: 'decision' })).rejects.toMatchObject({
      code: 'ai_empty_response',
      status: 502,
    });
    expect(mocks.settle).toHaveBeenCalledWith('user-1', 4_000, 0);
  });

  it('rejects an unsupported role before reserving budget or calling the provider', async () => {
    await expect(generateJson({ ...base, role: 'bogus' } as never)).rejects.toMatchObject({
      code: 'ai_unsupported_role',
    });
    expect(mocks.reserve).not.toHaveBeenCalled();
    expect(mocks.generateText).not.toHaveBeenCalled();
  });

  it('retries only transport and provider-capacity failures', async () => {
    await generateJson({ ...base, role: 'decision' });
    const shouldRetry = mocks.retryOptions?.shouldRetry;
    expect(shouldRetry).toBeTypeOf('function');

    const withStatus = (statusCode: number) => Object.assign(new Error('api'), { statusCode });
    expect(shouldRetry?.({ error: withStatus(429) })).toBe(true);
    expect(shouldRetry?.({ error: withStatus(503) })).toBe(true);
    expect(shouldRetry?.({ error: new NoObjectGeneratedError(noObjectArgs) })).toBe(false);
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
      output: decisionPayload,
      usage,
    });

    const result = await realGenerateJson({ ...base, role: 'decision' });

    expect(result).toEqual(decisionPayload);
    expect(mocks.generateText).toHaveBeenCalledTimes(2);
    // 15 measured tokens plus one failed attempt's 4_000-token reservation.
    expect(mocks.settle).toHaveBeenCalledWith('user-1', 4_000, 4_015);
    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ total_tokens: 4_015 }),
    );
  });

  it('falls back once to the configured fallback after a transient failure', async () => {
    mocks.getFallbackModelId.mockReturnValue('openai:gpt-5-fallback');
    mocks.generateText
      .mockRejectedValueOnce(Object.assign(new Error('rate limited'), { statusCode: 429 }))
      .mockResolvedValueOnce({ output: decisionPayload, usage });

    const result = await generateJson({ ...base, role: 'decision' });

    expect(result).toEqual(decisionPayload);
    expect(mocks.getFallbackModelId).toHaveBeenCalledWith('decision');
    expect(mocks.resolveModelById).toHaveBeenCalledWith('openai:gpt-5-fallback');
    expect(mocks.logError).toHaveBeenCalledWith(
      'ai_fallback_used',
      expect.objectContaining({
        role: 'decision',
        requestedModelId: 'google:decision',
        effectiveModelId: 'openai:gpt-5-fallback',
        reason: 'transient_provider_failure',
      }),
    );
    // Usage log records the model that actually executed, not the requested one.
    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'openai:gpt-5-fallback', total_tokens: 4_015 }),
    );
  });

  it('does not fall back when no fallback model is configured', async () => {
    mocks.generateText.mockRejectedValue(
      Object.assign(new Error('rate limited'), { statusCode: 429 }),
    );

    await expect(generateJson({ ...base, role: 'decision' })).rejects.toMatchObject({
      code: 'ai_unavailable',
    });
    expect(mocks.generateText).toHaveBeenCalledTimes(1);
    expect(mocks.logError).not.toHaveBeenCalledWith('ai_fallback_used', expect.anything());
  });

  it('never falls back on a malformed response, even with a fallback configured', async () => {
    mocks.getFallbackModelId.mockReturnValue('openai:gpt-5-fallback');
    mocks.generateText.mockRejectedValue(new NoObjectGeneratedError(noObjectArgs));

    await expect(generateJson({ ...base, role: 'decision' })).rejects.toMatchObject({
      code: 'ai_invalid_response',
    });
    expect(mocks.generateText).toHaveBeenCalledTimes(1);
    expect(mocks.logError).not.toHaveBeenCalledWith('ai_fallback_used', expect.anything());
  });

  it('skips a fallback identical to the requested model', async () => {
    mocks.getFallbackModelId.mockReturnValue('google:decision');
    mocks.generateText.mockRejectedValue(
      Object.assign(new Error('rate limited'), { statusCode: 429 }),
    );

    await expect(generateJson({ ...base, role: 'decision' })).rejects.toMatchObject({
      code: 'ai_unavailable',
    });
    expect(mocks.generateText).toHaveBeenCalledTimes(1);
    expect(mocks.logError).not.toHaveBeenCalledWith('ai_fallback_used', expect.anything());
  });

  it('reports the fallback as the executed model when the fallback attempt fails', async () => {
    mocks.getFallbackModelId.mockReturnValue('openai:gpt-5-fallback');
    mocks.generateText
      .mockRejectedValueOnce(Object.assign(new Error('rate limited'), { statusCode: 429 }))
      .mockRejectedValueOnce(new Error('network down'));

    await expect(generateJson({ ...base, role: 'decision' })).rejects.toMatchObject({
      code: 'ai_unavailable',
    });
    expect(mocks.logError).toHaveBeenCalledWith(
      'ai_request_failed',
      expect.objectContaining({ role: 'decision', modelId: 'openai:gpt-5-fallback' }),
    );
    expect(mocks.settle).toHaveBeenCalledWith('user-1', 4_000, 8_000);
    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'openai:gpt-5-fallback', total_tokens: 8_000 }),
    );
  });

  it('keeps the invalid-response error when the fallback returns a bad payload', async () => {
    mocks.getFallbackModelId.mockReturnValue('openai:gpt-5-fallback');
    mocks.generateText
      .mockRejectedValueOnce(Object.assign(new Error('rate limited'), { statusCode: 429 }))
      .mockResolvedValueOnce({ output: { unexpected: true }, usage });

    await expect(generateJson({ ...base, role: 'decision' })).rejects.toMatchObject({
      code: 'ai_invalid_response',
    });
    expect(mocks.logError).toHaveBeenCalledWith(
      'ai_invalid_response',
      expect.objectContaining({ role: 'decision', modelId: 'openai:gpt-5-fallback' }),
    );
  });
});
