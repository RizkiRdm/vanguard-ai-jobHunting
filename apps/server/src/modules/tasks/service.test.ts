import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '@vanguard/contracts';
import { parseEnv, setEnv } from '../../config/env.ts';
import { createApplyTask, createDiscoveryTask } from './service.ts';

const mocks = vi.hoisted(() => ({ insertTask: vi.fn() }));

vi.mock('./repository.ts', () => ({ insertTask: mocks.insertTask }));

const BASE = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'anon',
  SUPABASE_SECRET_KEY: 'service',
  SUPABASE_JWKS_URL: 'https://example.supabase.co/auth/v1/.well-known/jwks.json',
  GEMINI_API_KEY: 'key',
};

beforeEach(() => {
  mocks.insertTask.mockReset();
  mocks.insertTask.mockResolvedValue({ id: 'task-1' } as Task);
});

describe('task creation attempt limits', () => {
  it('passes the default TASK_MAX_ATTEMPTS to the repository', async () => {
    setEnv(parseEnv({ ...BASE }));

    await createDiscoveryTask('user-1', { query: 'backend engineer', limit: 5 });

    expect(mocks.insertTask).toHaveBeenCalledWith(expect.objectContaining({ maxAttempts: 3 }));
  });

  it('passes the configured TASK_MAX_ATTEMPTS for discovery and apply tasks', async () => {
    setEnv(parseEnv({ ...BASE, TASK_MAX_ATTEMPTS: '5' }));

    await createDiscoveryTask('user-1', { query: 'backend engineer', limit: 5 });
    await createApplyTask('user-1', { source_url: 'https://example.com/job/1' });

    expect(mocks.insertTask).toHaveBeenCalledTimes(2);
    expect(mocks.insertTask).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ maxAttempts: 5 }),
    );
    expect(mocks.insertTask).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ maxAttempts: 5 }),
    );
  });
});
