import { describe, expect, it } from 'vitest';
import {
  aiConfigStatus,
  envStatus,
  isAtLeast,
  minNodeVersion,
  missingRequiredDirs,
  parseEnvFile,
  requiredChromiumDirs,
} from './doctor.mjs';

describe('parseEnvFile', () => {
  it('reads keys, skipping comments and blanks', () => {
    const parsed = parseEnvFile('# note\nA=1\n\nexport B="two"\nC=\'three\'\nD=\n');
    expect(parsed).toEqual({ A: '1', B: 'two', C: 'three', D: '' });
  });
});

describe('envStatus', () => {
  it('separates present, placeholder and missing without exposing values', () => {
    const status = envStatus(['A', 'B', 'C'], { A: 'real', B: 'REPLACE_ME', C: '' });
    expect(status).toEqual([
      { name: 'A', status: 'present' },
      { name: 'B', status: 'placeholder' },
      { name: 'C', status: 'missing' },
    ]);
  });
});

describe('aiConfigStatus', () => {
  it('defaults both modes to Gemini flash and requires only GEMINI_API_KEY', () => {
    const status = aiConfigStatus({});
    expect(status.roles).toEqual([
      {
        name: 'AI_DECISION_MODEL',
        modelId: 'google:gemini-2.5-flash',
        provider: 'google',
        source: 'default',
      },
      {
        name: 'AI_EXTRACTION_MODEL',
        modelId: 'google:gemini-2.5-flash',
        provider: 'google',
        source: 'default',
      },
    ]);
    expect(status.requiredKeys).toEqual([
      { key: 'GEMINI_API_KEY', roles: ['AI_DECISION_MODEL', 'AI_EXTRACTION_MODEL'] },
    ]);
    expect(status.errors).toEqual([]);
  });

  it('requires only the providers the configured OpenAI/Anthropic models use', () => {
    const status = aiConfigStatus({
      AI_DECISION_MODEL: 'openai:gpt-5-decision',
      AI_EXTRACTION_MODEL: 'anthropic:claude-sonnet',
      OPENAI_API_KEY: 'sk-real',
      ANTHROPIC_API_KEY: 'sk-ant-real',
    });
    expect(status.requiredKeys).toEqual([
      { key: 'OPENAI_API_KEY', roles: ['AI_DECISION_MODEL'] },
      { key: 'ANTHROPIC_API_KEY', roles: ['AI_EXTRACTION_MODEL'] },
    ]);
    expect(status.errors).toEqual([]);
  });

  it('does not require Gemini when a Gemini key exists but Gemini is not selected', () => {
    const status = aiConfigStatus({
      AI_DECISION_MODEL: 'openai:gpt-5-decision',
      AI_EXTRACTION_MODEL: 'openai:gpt-5-mini',
      GEMINI_API_KEY: 'real-gemini-key',
      OPENAI_API_KEY: 'sk-real',
    });
    expect(status.requiredKeys).toEqual([
      { key: 'OPENAI_API_KEY', roles: ['AI_DECISION_MODEL', 'AI_EXTRACTION_MODEL'] },
    ]);
  });

  it('requires the selected provider key even when the key is missing', () => {
    const status = aiConfigStatus({ AI_DECISION_MODEL: 'anthropic:claude-sonnet' });
    expect(status.requiredKeys).toContainEqual({
      key: 'ANTHROPIC_API_KEY',
      roles: ['AI_DECISION_MODEL'],
    });
    expect(status.requiredKeys).toContainEqual({
      key: 'GEMINI_API_KEY',
      roles: ['AI_EXTRACTION_MODEL'],
    });
  });

  it('includes the opt-in fallback role and its provider key when configured', () => {
    const status = aiConfigStatus({ AI_DECISION_FALLBACK_MODEL: 'anthropic:claude-haiku' });
    expect(status.roles).toContainEqual({
      name: 'AI_DECISION_FALLBACK_MODEL',
      modelId: 'anthropic:claude-haiku',
      provider: 'anthropic',
      source: 'env',
    });
    expect(status.requiredKeys).toContainEqual({
      key: 'ANTHROPIC_API_KEY',
      roles: ['AI_DECISION_FALLBACK_MODEL'],
    });
  });

  it('flags bare provider, bare model, and legacy AI_MODEL as errors without echoing values', () => {
    expect(aiConfigStatus({ AI_DECISION_MODEL: 'openai:' }).errors).toEqual([
      {
        name: 'AI_DECISION_MODEL',
        message: 'AI_DECISION_MODEL must be provider:model (google, openai, or anthropic)',
      },
    ]);
    expect(aiConfigStatus({ AI_EXTRACTION_MODEL: 'gpt-5-mini' }).errors).toEqual([
      {
        name: 'AI_EXTRACTION_MODEL',
        message: 'AI_EXTRACTION_MODEL must be provider:model (google, openai, or anthropic)',
      },
    ]);
    expect(aiConfigStatus({ AI_MODEL: 'google:gemini-2.5-flash' }).errors).toEqual([
      {
        name: 'AI_MODEL',
        message: 'AI_MODEL has been removed; use AI_DECISION_MODEL and AI_EXTRACTION_MODEL instead',
      },
    ]);
    expect(aiConfigStatus({ AI_DECISION_FALLBACK_MODEL: 'google:' }).errors).toEqual([
      {
        name: 'AI_DECISION_FALLBACK_MODEL',
        message: 'AI_DECISION_FALLBACK_MODEL must be provider:model (google, openai, or anthropic)',
      },
    ]);
  });

  it('keeps requiredKeys empty of invalid roles so their keys are not demanded', () => {
    const status = aiConfigStatus({ AI_DECISION_MODEL: 'openai:' });
    expect(status.requiredKeys).toEqual([
      { key: 'GEMINI_API_KEY', roles: ['AI_EXTRACTION_MODEL'] },
    ]);
  });
});

describe('node version', () => {
  it('parses the major from engines', () => {
    expect(minNodeVersion('>=22')).toBe(22);
    expect(minNodeVersion(undefined)).toBe(0);
  });

  it('compares against the minimum', () => {
    expect(isAtLeast('24.18.0', 22)).toBe(true);
    expect(isAtLeast('22.0.0', 22)).toBe(true);
    expect(isAtLeast('20.11.1', 22)).toBe(false);
  });
});

describe('playwright browser revision', () => {
  const browsersJson = {
    browsers: [
      { name: 'chromium', revision: '1255' },
      { name: 'chromium-headless-shell', revision: '1255' },
      { name: 'firefox', revision: '1511' },
    ],
  };

  it('maps browsers.json revisions to cache dir names', () => {
    expect(requiredChromiumDirs(browsersJson)).toEqual([
      'chromium_headless_shell-1255',
      'chromium-1255',
    ]);
    expect(requiredChromiumDirs(undefined)).toEqual([]);
  });

  it('flags required builds absent from the cache', () => {
    const required = requiredChromiumDirs(browsersJson);
    expect(
      missingRequiredDirs(required, ['chromium-1255', 'chromium_headless_shell-1255']),
    ).toEqual([]);
    expect(missingRequiredDirs(required, ['chromium_headless_shell-1248'])).toEqual(required);
    expect(missingRequiredDirs(required, [])).toEqual(required);
  });
});
