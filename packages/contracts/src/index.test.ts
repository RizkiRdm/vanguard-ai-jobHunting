import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { ApprovalDetails, parseApplyPayload, parseDiscoveryPayload } from './index.ts';

describe('parseDiscoveryPayload', () => {
  it('accepts a valid payload', () => {
    expect(parseDiscoveryPayload({ query: 'backend engineer', limit: 20 })).toEqual({
      query: 'backend engineer',
      limit: 20,
    });
  });

  it('rejects a missing query', () => {
    expect(() => parseDiscoveryPayload({ limit: 20 })).toThrow(ZodError);
  });

  it('rejects an out-of-range limit', () => {
    expect(() => parseDiscoveryPayload({ query: 'backend', limit: 500 })).toThrow(ZodError);
  });
});

describe('parseApplyPayload', () => {
  it('accepts a valid payload', () => {
    expect(
      parseApplyPayload({ source_url: 'https://example.com/jobs/1', title: 'Engineer' }),
    ).toEqual({ source_url: 'https://example.com/jobs/1', title: 'Engineer' });
  });

  it('rejects a non-url source', () => {
    expect(() => parseApplyPayload({ source_url: 'not-a-url' })).toThrow(ZodError);
  });

  it('keeps a user_answer merged in by resume_task', () => {
    const payload = parseApplyPayload({
      source_url: 'https://example.com/jobs/1',
      user_answer: { visa: 'authorized' },
    });
    expect(payload.user_answer).toEqual({ visa: 'authorized' });
  });
});

describe('ApprovalDetails', () => {
  it('narrows the approval variant with submit_selector', () => {
    const details = ApprovalDetails.parse({
      kind: 'approval',
      submit_selector: 'button[type=submit]',
      job: { title: 'Engineer', company: 'Acme', url: 'https://example.com' },
    });
    expect(details.kind).toBe('approval');
    if (details.kind === 'approval') expect(details.submit_selector).toBe('button[type=submit]');
  });

  it('accepts the input variant', () => {
    expect(ApprovalDetails.parse({ kind: 'input' })).toEqual({ kind: 'input' });
  });

  it('rejects an unknown kind', () => {
    expect(() => ApprovalDetails.parse({ kind: 'bogus' })).toThrow(ZodError);
  });
});
