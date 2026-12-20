import type { Task, TaskStatus } from '@vanguard/contracts';
import { parseApplyPayload, parseDiscoveryPayload } from '@vanguard/contracts';
import { getEnv } from '../../config/env.ts';
import { logger } from '../../lib/logger.ts';
import { getAdminClient } from '../../lib/supabase.ts';
import * as queue from '../../infrastructure/queue.ts';
import { openSession } from '../../infrastructure/browser/session.ts';
import { searchJobs } from '../../infrastructure/browser/discovery.ts';
import { runApplication } from '../../infrastructure/browser/application.ts';
import { isAllowedDestination } from '../../infrastructure/browser/url-policy.ts';
import { insertJob } from '../jobs/repository.ts';
import { getProfile } from '../profile/repository.ts';
import * as repo from './repository.ts';

const log = logger.child({ service: 'task_worker' });

/** Thrown into a running workflow when this worker no longer owns the task lease. */
export class LeaseLostError extends Error {
  constructor(taskId: string) {
    super(`Task ${taskId} lease lost`);
    this.name = 'LeaseLostError';
  }
}

/**
 * Cooperative ownership check for workflow write points. Throws LeaseLostError
 * when the lease is confirmed lost (heartbeat rejected: cancelled, reclaimed,
 * or finished elsewhere) or unconfirmed (last heartbeat errored; writes pause
 * until a heartbeat succeeds again). In-flight browser steps are not
 * preemptible; checks run immediately before each persisted write.
 */
export type OwnershipChecker = () => void;

async function retryOrFail(task: Task, workerId: string, error: string): Promise<void> {
  // attempts counts prior failures; retry_task records this one, so backoff
  // is based on the count including the failure that just happened.
  await queue.retryTask(task.id, workerId, error, task.attempts + 1);
}

async function downloadResume(
  resumePath: string,
): Promise<{ name: string; buffer: Buffer } | null> {
  const { data, error } = await getAdminClient().storage.from('resumes').download(resumePath);
  if (error || !data) {
    log.warn('resume_download_failed', { resumePath, error: error?.message });
    return null;
  }
  return {
    name: resumePath.split('/').pop() ?? 'resume.pdf',
    buffer: Buffer.from(await data.arrayBuffer()),
  };
}

async function runDiscovery(
  task: Task,
  assertOwnership: OwnershipChecker,
): Promise<Record<string, unknown>> {
  const { query, limit } = parseDiscoveryPayload(task.payload);

  // Discovery scrapes public search results with TLS verification on, like
  // application tasks; certificate failures surface as navigation errors and
  // searchJobs falls back to the next endpoint.
  const session = await openSession(task.user_id);
  try {
    const candidates = await searchJobs(session.page, query, limit);
    const inserted: Array<{ id: string }> = [];
    for (const candidate of candidates) {
      assertOwnership();
      const job = await insertJob({
        userId: task.user_id,
        taskId: task.id,
        sourceUrl: candidate.url,
        title: candidate.title,
        company: candidate.company,
        location: candidate.location,
        description: candidate.snippet,
      });
      inserted.push(job);
    }
    log.info('discovery_finished', { taskId: task.id, found: inserted.length });
    return { found: inserted.length, job_ids: inserted.map((job) => job.id) };
  } finally {
    // Cleanup failure must not mask the original outcome (including lease loss).
    await session.close().catch((err: unknown) =>
      log.warn('session_close_failed', {
        taskId: task.id,
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }
}

async function runApplicationTask(
  task: Task,
  workerId: string,
  assertOwnership: OwnershipChecker,
): Promise<void> {
  const payload = parseApplyPayload(task.payload);
  const url = payload.source_url;

  // Fail before launching a browser when the user-supplied URL is not a
  // public http(s) destination; the session route guard re-checks every
  // navigation and redirect hop during the run.
  if (!(await isAllowedDestination(url))) {
    log.warn('application_destination_blocked', { taskId: task.id });
    throw new Error('Destination URL blocked by SSRF policy');
  }

  const profile = await getProfile(task.user_id);
  const approved = Boolean(task.approval && 'approved_at' in task.approval);
  const submitSelector =
    task.approval?.details?.kind === 'approval'
      ? (task.approval.details.submit_selector ?? null)
      : null;

  const userAnswer =
    typeof payload.user_answer === 'object' && payload.user_answer !== null
      ? JSON.stringify(payload.user_answer)
      : '';

  const goal = [
    `Fill and submit the job application for "${payload.title ?? 'the job'}"`,
    `Candidate: ${profile?.full_name ?? 'unknown'}`,
    `Target role: ${profile?.target_role ?? 'unknown'}`,
    `Summary: ${profile?.summary ?? 'not provided'}`,
    `Expected salary: ${profile?.expected_salary ?? 'not provided'}`,
    userAnswer ? `Answers supplied by the user: ${userAnswer}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const resume = profile?.resume_path ? await downloadResume(profile.resume_path) : null;

  const session = await openSession(task.user_id);
  try {
    const outcome = await runApplication({
      page: session.page,
      userId: task.user_id,
      url,
      goal,
      resume,
      approved,
      submitSelector,
      assertOwnership,
    });

    // request_approval returns void, so ownership is asserted here; a race
    // after the check no-ops inside the SQL worker+running filter.
    if (outcome.kind === 'awaiting_approval') {
      assertOwnership();
      await queue.requestApproval(task.id, workerId, outcome.reason, {
        kind: 'approval',
        submit_selector: outcome.submitSelector,
        job: { title: payload.title ?? null, company: payload.company ?? null, url },
      });
      log.info('task_awaiting_approval', { taskId: task.id });
      return;
    }

    if (outcome.kind === 'awaiting_input') {
      assertOwnership();
      await queue.requestApproval(task.id, workerId, outcome.reason, { kind: 'input' });
      log.info('task_awaiting_input', { taskId: task.id });
      return;
    }

    if (outcome.kind === 'submitted') {
      assertOwnership();
      const finished = await repo.finishTask({
        taskId: task.id,
        workerId,
        status: 'succeeded',
        result: { submitted_at: new Date().toISOString(), url },
      });
      if (!finished) {
        log.warn('application_finish_rejected', { taskId: task.id });
        throw new LeaseLostError(task.id);
      }
      log.info('application_submitted', { taskId: task.id });
      return;
    }

    throw new Error(outcome.reason);
  } finally {
    await session.close().catch((err: unknown) =>
      log.warn('session_close_failed', {
        taskId: task.id,
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }
}

export interface TaskWorkerDeps {
  config: { concurrency: number; pollMs: number; leaseSeconds: number };
  claim: (workerId: string, leaseSeconds: number) => Promise<Task | null>;
  heartbeat: (taskId: string, workerId: string, leaseSeconds: number) => Promise<boolean>;
  finish: (input: {
    taskId: string;
    workerId: string;
    status: TaskStatus;
    result?: Record<string, unknown>;
    error?: string;
  }) => Promise<boolean>;
  reclaim: () => Promise<number>;
  runDiscovery: (task: Task, assertOwnership: OwnershipChecker) => Promise<Record<string, unknown>>;
  runApply: (task: Task, workerId: string, assertOwnership: OwnershipChecker) => Promise<void>;
}

function envConfig(): TaskWorkerDeps['config'] {
  const env = getEnv();
  return {
    concurrency: env.WORKER_CONCURRENCY,
    pollMs: env.WORKER_POLL_MS,
    leaseSeconds: env.TASK_LEASE_SECONDS,
  };
}

export class TaskWorker {
  private readonly workerId: string;
  private readonly config: TaskWorkerDeps['config'];
  private readonly deps: Omit<TaskWorkerDeps, 'config'>;
  private readonly inFlight = new Set<Promise<void>>();
  private stopping = false;

  constructor(workerId = `worker-${process.pid}`, deps: Partial<TaskWorkerDeps> = {}) {
    const { config, ...overrides } = deps;
    this.workerId = workerId;
    this.config = config ?? envConfig();
    this.deps = {
      claim: (w, l) => repo.claimNextTask(w, l),
      heartbeat: (t, w, l) => repo.heartbeatTask(t, w, l),
      finish: (input) => repo.finishTask(input),
      reclaim: () => repo.reclaimExpiredTasks().catch(() => 0),
      runDiscovery,
      runApply: runApplicationTask,
      ...overrides,
    };
  }

  async run(): Promise<void> {
    log.info('worker_started', {
      workerId: this.workerId,
      concurrency: this.config.concurrency,
      provider: 'postgres_task_queue',
    });

    let active = 0;
    let lastReclaim = 0;

    while (!this.stopping) {
      if (active >= this.config.concurrency) {
        await this.sleep(200);
        continue;
      }

      if (Date.now() - lastReclaim > 60_000) {
        lastReclaim = Date.now();
        const reclaimed = await this.deps.reclaim();
        if (reclaimed > 0) log.warn('tasks_reclaimed', { count: reclaimed });
      }

      const task = await this.deps.claim(this.workerId, this.config.leaseSeconds).catch((err) => {
        log.error('claim_failed', { error: err instanceof Error ? err.message : String(err) });
        return null;
      });

      if (!task) {
        await this.sleep(this.config.pollMs);
        continue;
      }

      active += 1;
      const running = this.execute(task).finally(() => {
        active -= 1;
        this.inFlight.delete(running);
      });
      this.inFlight.add(running);
    }

    // Graceful shutdown: let claimed tasks settle before the process closes the pool,
    // so we do not strand a half-written application mid-run.
    if (this.inFlight.size > 0) {
      log.info('worker_draining', { tasks: this.inFlight.size });
      await Promise.allSettled([...this.inFlight]);
    }

    log.info('worker_stopped', { workerId: this.workerId });
  }

  stop(): void {
    this.stopping = true;
  }

  private async execute(task: Task): Promise<void> {
    const log2 = log.child({ taskId: task.id, userId: task.user_id, type: task.type });
    let leaseLost = false;
    let leaseUnconfirmed = false;
    let heartbeatInFlight = false;
    const assertOwnership: OwnershipChecker = () => {
      if (leaseLost || leaseUnconfirmed) throw new LeaseLostError(task.id);
    };
    const heartbeat = setInterval(
      () => {
        if (heartbeatInFlight) return;
        heartbeatInFlight = true;
        void this.deps
          .heartbeat(task.id, this.workerId, this.config.leaseSeconds)
          .then((ok) => {
            if (!ok) {
              leaseLost = true;
              log2.warn('task_lease_lost', { reason: 'heartbeat_rejected' });
              clearInterval(heartbeat);
            } else {
              leaseUnconfirmed = false;
            }
          })
          .catch((err: unknown) => {
            leaseUnconfirmed = true;
            log2.error('task_heartbeat_failed', {
              error: err instanceof Error ? err.message : String(err),
            });
          })
          .finally(() => {
            heartbeatInFlight = false;
          });
      },
      Math.max(5000, Math.floor((this.config.leaseSeconds * 1000) / 3)),
    );

    try {
      if (task.type === 'discover') {
        const result = await this.deps.runDiscovery(task, assertOwnership);
        assertOwnership();
        const finished = await this.deps.finish({
          taskId: task.id,
          workerId: this.workerId,
          status: 'succeeded',
          result,
        });
        if (!finished) {
          log2.warn('task_finish_rejected');
          return;
        }
      } else if (task.type === 'apply') {
        await this.deps.runApply(task, this.workerId, assertOwnership);
        assertOwnership();
      } else {
        throw new Error(`Unsupported task type: ${task.type}`);
      }
      log2.info('task_finished');
    } catch (error) {
      if (error instanceof LeaseLostError) {
        // Not the owner (or unconfirmed): finish/retry SQL filters would
        // no-op, so skip explicitly instead of simulating a transition.
        log2.warn('task_aborted_lease_lost', { confirmed: leaseLost });
      } else {
        const message = error instanceof Error ? error.message : String(error);
        log2.error('task_failed', { error: message });
        await retryOrFail(task, this.workerId, message).catch((err: unknown) =>
          log2.error('task_retry_failed', {
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      }
    } finally {
      clearInterval(heartbeat);
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
