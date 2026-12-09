import { describe, expect, it } from 'vitest';
import {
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
