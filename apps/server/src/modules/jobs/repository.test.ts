import { describe, expect, it } from 'vitest';
import { canonicalizeJobUrl } from './repository.ts';

describe('canonicalizeJobUrl', () => {
  it('preserves scheme and lowercases host', () => {
    expect(canonicalizeJobUrl('http://EXAMPLE.com/jobs/1')).toBe('http://example.com/jobs/1');
    expect(canonicalizeJobUrl('HTTPS://Example.COM/jobs/1')).toBe('https://example.com/jobs/1');
    expect(canonicalizeJobUrl('http://example.com/jobs/1')).not.toBe(
      canonicalizeJobUrl('https://example.com/jobs/1'),
    );
  });

  it('drops default ports and fragments', () => {
    expect(canonicalizeJobUrl('https://example.com:443/jobs/1#apply')).toBe(
      'https://example.com/jobs/1',
    );
    expect(canonicalizeJobUrl('http://example.com:80/jobs/1')).toBe('http://example.com/jobs/1');
  });

  it('keeps non-default ports', () => {
    expect(canonicalizeJobUrl('https://example.com:8443/jobs/1')).toBe(
      'https://example.com:8443/jobs/1',
    );
  });

  it('removes known tracking parameters and keeps meaningful ones', () => {
    expect(
      canonicalizeJobUrl(
        'https://example.com/jobs/1?utm_source=ddg&utm_medium=cpc&id=42&fbclid=abc&ref=x',
      ),
    ).toBe('https://example.com/jobs/1?id=42');
    expect(canonicalizeJobUrl('https://example.com/jobs/1?utm_campaign=y')).toBe(
      'https://example.com/jobs/1',
    );
    expect(canonicalizeJobUrl('https://example.com/jobs/1?UTM_SOURCE=ddg&id=1')).toBe(
      'https://example.com/jobs/1?id=1',
    );
  });

  it('strips trailing slashes on paths but keeps the root path', () => {
    expect(canonicalizeJobUrl('https://example.com/jobs/1/')).toBe('https://example.com/jobs/1');
    expect(canonicalizeJobUrl('https://example.com/jobs/1/?id=1')).toBe(
      'https://example.com/jobs/1?id=1',
    );
    expect(canonicalizeJobUrl('https://example.com/')).toBe('https://example.com/');
  });

  it('preserves path case and query values, and sorts parameters by name', () => {
    expect(canonicalizeJobUrl('https://example.com/Jobs/AbC?B=2&a=1')).toBe(
      'https://example.com/Jobs/AbC?B=2&a=1',
    );
    expect(canonicalizeJobUrl('https://example.com/jobs/1?b=2&a=1')).toBe(
      'https://example.com/jobs/1?a=1&b=2',
    );
    expect(canonicalizeJobUrl('https://example.com/jobs/1?b=2&a=1')).toBe(
      canonicalizeJobUrl('https://example.com/jobs/1?a=1&b=2'),
    );
  });

  it('does not merge different jobs', () => {
    const base = canonicalizeJobUrl('https://example.com/jobs/1?id=1');
    expect(canonicalizeJobUrl('https://example.com/jobs/1?id=2')).not.toBe(base);
    expect(canonicalizeJobUrl('https://example.com/jobs/2?id=1')).not.toBe(base);
    expect(canonicalizeJobUrl('https://example.com/JOBS/1?id=1')).not.toBe(base);
    expect(canonicalizeJobUrl('https://other.example.com/jobs/1?id=1')).not.toBe(base);
  });

  it('rejects malformed URLs instead of inventing a canonical form', () => {
    expect(() => canonicalizeJobUrl('not a url')).toThrow();
    expect(() => canonicalizeJobUrl('')).toThrow();
  });
});
