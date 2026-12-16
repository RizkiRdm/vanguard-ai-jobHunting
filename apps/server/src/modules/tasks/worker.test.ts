import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '@vanguard/contracts';
import type * as Queue from '../../infrastructure/queue.ts';
import type * as UrlPolicy from '../../infrastructure/browser/url-policy.ts';
import type * as TaskRepo from './repository.ts';
import { TaskWorker } from './worker.ts';

const mocks = vi.hoisted(() => ({
  logs: [] as Array<{ level: string; event: string; meta?: Record<string, unknown> }>,
  close: vi.fn(),
  openSession: vi.fn(),
  searchJobs: vi.fn(),
  insertJob: vi.fn(),
  runApplication: vi.fn(),
  finishTask: vi.fn(),
  retryTask: vi.fn(),
  getProfile: vi.fn(),
  isAllowedDestination: vi.fn(),
}));

vi.mock('../../lib/logger.ts', () => {
  type LogFn = (event: string, meta?: Record<string, unknown>) => void;
  type MockLogger = { info: LogFn; warn: LogFn; error: LogFn; child: () => MockLogger };
  const make =
    (level: string): LogFn =>
    (event, meta) => {
      mocks.logs.push({ level, event, meta });
    };
  const logger: MockLogger = {
    info: make('info'),
    warn: make('warn'),
    error: make('error'),
    child: () => logger,
  };
  return { logger };
});

vi.mock('../../infrastructure/browser/session.ts', () => ({
  openSession: mocks.openSession,
}));

vi.mock('../../infrastructure/browser/discovery.ts', () => ({
  searchJobs: mocks.searchJobs,
}));

vi.mock('../../infrastructure/browser/application.ts', () => ({
  runApplication: mocks.runApplication,
}));

vi.mock('../../infrastructure/browser/url-policy.ts', async (importOriginal) => {
  const orig = await importOriginal<typeof UrlPolicy>();
  return { ...orig, isAllowedDestination: mocks.isAllowedDestination };
});

vi.mock('../jobs/repository.ts', () => ({
  insertJob: mocks.insertJob,
}));

vi.mock('../profile/repository.ts', () => ({
  getProfile: mocks.getProfile,
}));

vi.mock('../../infrastructure/queue.ts', async (importOriginal) => {
  const orig = await importOriginal<typeof Queue>();
  return { ...orig, retryTask: mocks.retryTask };
});

vi.mock('./repository.ts', async (importOriginal) => {
  const orig = await importOriginal<typeof TaskRepo>();
  return { ...orig, finishTask: mocks.finishTask };
});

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

function claimOnce(task: Task): () => Promise<Task | null> {
  let claimed = false;
  return async () => {
    if (claimed) return null;
    claimed = true;
    return task;
  };
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const logEvents = (level: string): string[] =>
  mocks.logs.filter((entry) => entry.level === level).map((entry) => entry.event);

beforeEach(() => {
  mocks.logs.length = 0;
  mocks.close.mockReset();
  mocks.close.mockResolvedValue(undefined);
  mocks.openSession.mockReset();
  mocks.openSession.mockResolvedValue({ page: {}, close: mocks.close });
  mocks.searchJobs.mockReset();
  mocks.searchJobs.mockResolvedValue([
    { url: 'https://example.com/1', title: 'T1', company: 'C1', location: 'L1', snippet: 'S1' },
    { url: 'https://example.com/2', title: 'T2', company: 'C2', location: 'L2', snippet: 'S2' },
    { url: 'https://example.com/3', title: 'T3', company: 'C3', location: 'L3', snippet: 'S3' },
  ]);
  mocks.insertJob.mockReset();
  mocks.insertJob.mockImplementation(async () => ({ id: 'job-x' }));
  mocks.runApplication.mockReset();
  mocks.runApplication.mockResolvedValue({ kind: 'submitted' });
  mocks.finishTask.mockReset();
  mocks.finishTask.mockResolvedValue(true);
  mocks.retryTask.mockReset();
  mocks.retryTask.mockResolvedValue(undefined);
  mocks.getProfile.mockReset();
  mocks.getProfile.mockResolvedValue(null);
  mocks.isAllowedDestination.mockReset();
  mocks.isAllowedDestination.mockResolvedValue(true);
});

afterEach(() => {
  vi.useRealTimers();
});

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

  it('stops discovery writes after lease loss and cleanup failure does not mask it', async () => {
    vi.useFakeTimers();
    const gate = deferred();
    let inserted = 0;
    mocks.insertJob.mockImplementation(async () => {
      inserted += 1;
      if (inserted === 1) await gate.promise;
      return { id: `job-${inserted}` };
    });
    mocks.close.mockRejectedValue(new Error('close boom'));
    const finish = vi.fn(async () => true);
    const worker = new TaskWorker('w-test', {
      config: { concurrency: 1, pollMs: 1, leaseSeconds: 30 },
      claim: claimOnce(fakeTask),
      heartbeat: async () => false,
      finish,
      reclaim: async () => 0,
      // runDiscovery stays the real implementation over the mocked session,
      // searchJobs and insertJob above.
    });

    const runP = worker.run();
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.advanceTimersByTimeAsync(0);
    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(0);

    expect(mocks.insertJob).toHaveBeenCalledTimes(1);
    expect(mocks.close).toHaveBeenCalledTimes(1);
    expect(finish).not.toHaveBeenCalled();
    expect(logEvents('warn')).toContain('task_lease_lost');
    expect(logEvents('warn')).toContain('session_close_failed');
    expect(logEvents('warn')).toContain('task_aborted_lease_lost');
    expect(logEvents('error')).not.toContain('task_failed');
    expect(logEvents('info')).not.toContain('task_finished');

    worker.stop();
    await vi.advanceTimersByTimeAsync(1000);
    await runP;
  });

  it('blocks writes while heartbeat is unconfirmed and does not finish', async () => {
    vi.useFakeTimers();
    const gate = deferred();
    const finish = vi.fn(async () => true);
    const worker = new TaskWorker('w-test', {
      config: { concurrency: 1, pollMs: 1, leaseSeconds: 30 },
      claim: claimOnce(fakeTask),
      heartbeat: async () => {
        throw new Error('db down');
      },
      finish,
      reclaim: async () => 0,
      runDiscovery: async (_task: Task, assertOwnership: () => void) => {
        await gate.promise;
        assertOwnership();
        return { found: 0, job_ids: [] };
      },
    });

    const runP = worker.run();
    await vi.advanceTimersByTimeAsync(10_000);
    await vi.advanceTimersByTimeAsync(0);
    gate.resolve();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(0);

    expect(finish).not.toHaveBeenCalled();
    expect(logEvents('error')).toContain('task_heartbeat_failed');
    expect(logEvents('warn')).toContain('task_aborted_lease_lost');
    expect(logEvents('info')).not.toContain('task_finished');

    worker.stop();
    await vi.advanceTimersByTimeAsync(1000);
    await runP;
  });

  it('does not log success when finish is rejected', async () => {
    const finish = vi.fn(async () => false);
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
      finish,
      reclaim: async () => 0,
      runDiscovery: async () => ({ found: 1, job_ids: ['job-1'] }),
    });

    await worker.run();

    expect(finish).toHaveBeenCalledTimes(1);
    expect(logEvents('warn')).toContain('task_finish_rejected');
    expect(logEvents('info')).not.toContain('task_finished');
  });

  it('does not log submitted when the apply finishTask is rejected', async () => {
    mocks.finishTask.mockResolvedValue(false);
    const applyTask: Task = {
      ...fakeTask,
      type: 'apply',
      payload: { source_url: 'https://example.com/apply/1', title: 'Backend Engineer' },
    };
    const finish = vi.fn(async () => true);
    let claims = 0;
    const worker = new TaskWorker('w-test', {
      config: { concurrency: 1, pollMs: 1, leaseSeconds: 30 },
      claim: async () => {
        if (claims++ > 0) {
          worker.stop();
          return null;
        }
        return applyTask;
      },
      heartbeat: async () => true,
      finish,
      reclaim: async () => 0,
      // runApply stays the real implementation over mocked browser/profile/repo.
    });

    await worker.run();

    expect(mocks.finishTask).toHaveBeenCalledTimes(1);
    expect(finish).not.toHaveBeenCalled();
    expect(mocks.close).toHaveBeenCalledTimes(1);
    expect(logEvents('warn')).toContain('application_finish_rejected');
    expect(logEvents('info')).not.toContain('application_submitted');
  });

  it('passes the failure count including this failure to retry backoff', async () => {
    const running: Task = { ...fakeTask, attempts: 2 };
    let claims = 0;
    const worker = new TaskWorker('w-test', {
      config: { concurrency: 1, pollMs: 1, leaseSeconds: 30 },
      claim: async () => {
        if (claims++ > 0) {
          worker.stop();
          return null;
        }
        return running;
      },
      heartbeat: async () => true,
      finish: async () => true,
      reclaim: async () => 0,
      runDiscovery: async () => {
        throw new Error('boom');
      },
    });

    await worker.run();

    expect(mocks.retryTask).toHaveBeenCalledTimes(1);
    expect(mocks.retryTask).toHaveBeenCalledWith(running.id, 'w-test', 'boom', 3);
    expect(logEvents('error')).toContain('task_failed');
  });
});
