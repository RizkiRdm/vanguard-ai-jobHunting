import { beforeAll, describe, expect, it } from 'vitest';
import { parseEnv, setEnv } from '../../config/env.ts';
import type * as Models from './models.ts';

const BASE = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'anon',
  SUPABASE_SECRET_KEY: 'service',
  SUPABASE_JWKS_URL: 'https://example.supabase.co/auth/v1/.well-known/jwks.json',
};

describe('model router', () => {
  let models: typeof Models;

  beforeAll(async () => {
    setEnv(parseEnv({ ...BASE, GEMINI_API_KEY: 'gemini-key' }));
    models = await import('./models.ts');
  });

  it('defaults both roles to the Gemini decision model', () => {
    expect(models.getModelId('decision')).toBe('google:gemini-2.5-flash');
    expect(models.getModelId('extraction')).toBe('google:gemini-2.5-flash');
  });

  it('resolves the configured model for a role', () => {
    expect(models.resolveModel('decision')).toHaveProperty('modelId', 'gemini-2.5-flash');
  });

  it('resolves a non-Google provider without code changes', () => {
    setEnv(
      parseEnv({
        ...BASE,
        OPENAI_API_KEY: 'openai-key',
        AI_DECISION_MODEL: 'openai:gpt-5',
        AI_EXTRACTION_MODEL: 'openai:gpt-5',
      }),
    );
    expect(models.resolveModel('extraction')).toHaveProperty('modelId', 'gpt-5');
  });

  it('resolves each role to its own configured model, never the other role', () => {
    setEnv(
      parseEnv({
        ...BASE,
        GEMINI_API_KEY: 'gemini-key',
        OPENAI_API_KEY: 'openai-key',
        AI_DECISION_MODEL: 'openai:gpt-5-decision',
        AI_EXTRACTION_MODEL: 'google:gemini-2.5-flash',
      }),
    );
    expect(models.getModelId('decision')).toBe('openai:gpt-5-decision');
    expect(models.getModelId('extraction')).toBe('google:gemini-2.5-flash');
    expect(models.resolveModel('decision')).toHaveProperty('modelId', 'gpt-5-decision');
    expect(models.resolveModel('extraction')).toHaveProperty('modelId', 'gemini-2.5-flash');
  });

  it('exposes a decision-only fallback model when configured', () => {
    setEnv(
      parseEnv({
        ...BASE,
        GEMINI_API_KEY: 'gemini-key',
        OPENAI_API_KEY: 'openai-key',
        AI_DECISION_FALLBACK_MODEL: 'openai:gpt-5-mini',
      }),
    );
    expect(models.getFallbackModelId('decision')).toBe('openai:gpt-5-mini');
    expect(models.getFallbackModelId('extraction')).toBeUndefined();
    expect(models.resolveModelById('openai:gpt-5-mini')).toHaveProperty('modelId', 'gpt-5-mini');
  });

  it('defaults to no fallback model for any role', () => {
    setEnv(parseEnv({ ...BASE, GEMINI_API_KEY: 'gemini-key' }));
    expect(models.getFallbackModelId('decision')).toBeUndefined();
    expect(models.getFallbackModelId('extraction')).toBeUndefined();
  });
});
