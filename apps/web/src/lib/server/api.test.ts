import { describe, expect, it, vi } from 'vitest';

vi.mock('$app/env/private', () => ({
  API_BASE_URL: 'http://localhost:8000',
}));

import { toAction, unwrap, type ApiResult } from './api';

describe('api helpers', () => {
  it('unwrap returns data on success', () => {
    const res: ApiResult<string> = { ok: true, data: 'hello' };
    expect(unwrap(res)).toBe('hello');
  });

  it('unwrap throws on failure', () => {
    const res: ApiResult<string> = { ok: false, status: 404, message: 'Not found' };
    expect(() => unwrap(res)).toThrow();
  });

  it('toAction throws on success', () => {
    const res: ApiResult<{ id: number }> = { ok: true, data: { id: 1 } };
    expect(() => toAction(res)).toThrow();
  });

  it('toAction returns SvelteKit ActionFailure on failure', () => {
    const res: ApiResult<{ id: number }> = { ok: false, status: 400, message: 'Invalid input' };
    const failure = toAction(res);
    expect(failure).toBeDefined();
    expect(failure?.status).toBe(400);
    expect(failure?.data).toEqual({ error: 'Invalid input' });
  });
});
