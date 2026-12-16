import type { PathLike } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { getEnv, parseEnv, REPO_ROOT_ENV, setEnv } from './env.ts';

const BASE = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'anon',
  SUPABASE_SECRET_KEY: 'service',
  SUPABASE_JWKS_URL: 'https://example.supabase.co/auth/v1/.well-known/jwks.json',
};

const REQUIRED = { ...BASE, GEMINI_API_KEY: 'key' };

describe('parseEnv', () => {
  it('applies safe defaults', () => {
    const env = parseEnv({ ...REQUIRED });
    expect(env.NODE_ENV).toBe('development');
    expect(env.API_PORT).toBe(8000);
    expect(env.WORKER_CONCURRENCY).toBe(2);
    expect(env.BROWSER_HEADLESS).toBe(true);
    expect(env.AI_DECISION_MODEL).toBe('google:gemini-2.5-flash');
    expect(env.AI_EXTRACTION_MODEL).toBe('google:gemini-2.5-flash');
  });

  it('requires a key only for the configured provider', () => {
    const openAiModels = {
      AI_DECISION_MODEL: 'openai:gpt-5',
      AI_EXTRACTION_MODEL: 'openai:gpt-5',
    };
    expect(parseEnv({ ...BASE, OPENAI_API_KEY: 'key', ...openAiModels }).AI_DECISION_MODEL).toBe(
      'openai:gpt-5',
    );
    expect(() => parseEnv({ ...BASE, ...openAiModels })).toThrow(/OPENAI_API_KEY/);

    const anthropicModels = {
      AI_DECISION_MODEL: 'anthropic:claude',
      AI_EXTRACTION_MODEL: 'anthropic:claude',
    };
    expect(
      parseEnv({ ...BASE, ANTHROPIC_API_KEY: 'key', ...anthropicModels }).AI_EXTRACTION_MODEL,
    ).toBe('anthropic:claude');
    expect(() => parseEnv({ ...BASE, ...anthropicModels })).toThrow(/ANTHROPIC_API_KEY/);
  });

  it('rejects model strings without a supported provider', () => {
    expect(() => parseEnv({ ...REQUIRED, AI_DECISION_MODEL: 'gemini-2.5-flash' })).toThrow(
      /AI_DECISION_MODEL must be provider:model/,
    );
  });

  it('rejects an empty model id but accepts a full provider:model', () => {
    expect(() => parseEnv({ ...REQUIRED, AI_DECISION_MODEL: 'google:' })).toThrow(
      /AI_DECISION_MODEL must be provider:model/,
    );
    expect(
      parseEnv({ ...REQUIRED, AI_DECISION_MODEL: 'google:gemini-2.5-flash' }).AI_DECISION_MODEL,
    ).toBe('google:gemini-2.5-flash');
  });

  it('defaults to no decision fallback model', () => {
    expect(parseEnv({ ...REQUIRED }).AI_DECISION_FALLBACK_MODEL).toBeUndefined();
  });

  it('accepts a valid decision fallback model with its provider key', () => {
    expect(
      parseEnv({
        ...REQUIRED,
        OPENAI_API_KEY: 'key',
        AI_DECISION_FALLBACK_MODEL: 'openai:gpt-5-mini',
      }).AI_DECISION_FALLBACK_MODEL,
    ).toBe('openai:gpt-5-mini');
  });

  it('rejects a malformed decision fallback model', () => {
    expect(() => parseEnv({ ...REQUIRED, AI_DECISION_FALLBACK_MODEL: 'openai:' })).toThrow(
      /AI_DECISION_FALLBACK_MODEL must be provider:model/,
    );
  });

  it('requires the fallback provider key', () => {
    expect(() =>
      parseEnv({ ...REQUIRED, AI_DECISION_FALLBACK_MODEL: 'openai:gpt-5-mini' }),
    ).toThrow(/OPENAI_API_KEY is required when AI_DECISION_FALLBACK_MODEL uses openai/);
  });

  it('rejects the removed AI_MODEL variable', () => {
    expect(() => parseEnv({ ...REQUIRED, AI_MODEL: 'gemini-2.0-flash' })).toThrow(
      /AI_MODEL has been removed.*AI_DECISION_MODEL.*AI_EXTRACTION_MODEL/,
    );
  });

  it('fails fast when required values are missing', () => {
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
    expect(() => parseEnv({})).toThrow(/SUPABASE_SECRET_KEY/);
  });

  it('rejects malformed values instead of falling back', () => {
    expect(() => parseEnv({ ...REQUIRED, SUPABASE_URL: 'not-a-url' })).toThrow(
      /SUPABASE_URL must be a URL/,
    );
    expect(() => parseEnv({ ...REQUIRED, API_PORT: '70000' })).toThrow(/API_PORT/);
  });

  it('reads BROWSER_HEADLESS=false as false', () => {
    expect(parseEnv({ ...REQUIRED, BROWSER_HEADLESS: 'false' }).BROWSER_HEADLESS).toBe(false);
  });

  it('defaults TASK_MAX_ATTEMPTS to 3 and accepts configured values', () => {
    expect(parseEnv({ ...REQUIRED }).TASK_MAX_ATTEMPTS).toBe(3);
    expect(parseEnv({ ...REQUIRED, TASK_MAX_ATTEMPTS: '5' }).TASK_MAX_ATTEMPTS).toBe(5);
    expect(parseEnv({ ...REQUIRED, TASK_MAX_ATTEMPTS: '1' }).TASK_MAX_ATTEMPTS).toBe(1);
  });

  it('rejects out-of-range TASK_MAX_ATTEMPTS instead of falling back', () => {
    expect(() => parseEnv({ ...REQUIRED, TASK_MAX_ATTEMPTS: '0' })).toThrow(/TASK_MAX_ATTEMPTS/);
    expect(() => parseEnv({ ...REQUIRED, TASK_MAX_ATTEMPTS: '11' })).toThrow(/TASK_MAX_ATTEMPTS/);
    expect(() => parseEnv({ ...REQUIRED, TASK_MAX_ATTEMPTS: 'abc' })).toThrow(/TASK_MAX_ATTEMPTS/);
  });
});

describe('getEnv', () => {
  it('loads .env from the working directory and the repo root', () => {
    setEnv(parseEnv({ ...REQUIRED }));
    const calls: Array<string | undefined> = [];
    const spy = vi.spyOn(process, 'loadEnvFile').mockImplementation((path?: PathLike) => {
      calls.push(typeof path === 'string' ? path : undefined);
    });
    getEnv();
    spy.mockRestore();
    expect(calls).toContain(resolve(process.cwd(), '.env'));
    expect(calls).toContain(REPO_ROOT_ENV);
  });
});
