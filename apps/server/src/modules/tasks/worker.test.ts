import { describe, expect, it } from 'vitest';
import type { Task } from '@vanguard/contracts';
import { TaskWorker } from './worker.ts';

const fakeTask: Task = {
  id: '00000000-0000-4000-8000-000000000001',
  user_id: '00000000-0000-4000-8000-000000000002',
  parent_id: null,
  type: 'discover',
  status: 'queued',
  payload: { query: 'backend engineer', limit: 5 },
  result: null,
  error: null,
  attempts: 0,
  max_attempts: 3,
  approval: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  started_at: null,
  finished_at: null,
};

describe('TaskWorker loop with injected deps', () => {
  it('claims a discovery task, dispatches it, finishes succeeded', async () => {
    const events: string[] = [];
    const finishes: Array<{ status: string; result?: Record<string, unknown> }> = [];
    let claims = 0;
    const worker = new TaskWorker('w-test', {
      config: { concurrency: 1, pollMs: 1, leaseSeconds: 30 },
      claim: async () => {
        if (claims++ > 0) {
          worker.stop();
          return null;
        }
        return fakeTask;
      },
      heartbeat: async () => true,
      finish: async (input) => {
        events.push(`finish:${input.status}`);
        finishes.push({ status: input.status, result: input.result });
        return true;
      },
      reclaim: async () => 0,
      runDiscovery: async () => {
        events.push('discover');
        return { found: 2, job_ids: ['job-1', 'job-2'] };
      },
      runApply: async () => {
        events.push('apply');
      },
    });

    await worker.run();

    expect(events).toEqual(['discover', 'finish:succeeded']);
    expect(finishes).toEqual([
      { status: 'succeeded', result: { found: 2, job_ids: ['job-1', 'job-2'] } },
    ]);
  });
});
