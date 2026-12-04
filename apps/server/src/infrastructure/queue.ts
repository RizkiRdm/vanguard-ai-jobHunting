import type { ApprovalDetails, TaskStatus } from '@vanguard/contracts';
import { sql, type SQL } from 'drizzle-orm';
import type { TaskRow } from '../db/schema.ts';
import { getDrizzle } from '../lib/db.ts';

/**
 * The only module that invokes Postgres functions (`public.*`) for the task
 * queue, rate limiting and the LLM token budget. Function semantics live in
 * supabase/migrations; this file is the typed seam over them.
 */

async function selectRows<T>(query: SQL): Promise<T[]> {
  return (await getDrizzle().execute(query)) as unknown as T[];
}

async function selectFlag(query: SQL, column: string): Promise<boolean> {
  const rows = await selectRows<Record<string, boolean>>(query);
  return rows[0]?.[column] === true;
}

export async function claimTaskRow(
  workerId: string,
  leaseSeconds: number,
): Promise<TaskRow | null> {
  const rows = await selectRows<TaskRow>(
    sql`select * from public.claim_task(${workerId}, ${leaseSeconds})`,
  );
  return rows[0] ?? null;
}

export async function heartbeatTask(
  taskId: string,
  workerId: string,
  leaseSeconds: number,
): Promise<boolean> {
  return selectFlag(
    sql`select public.heartbeat_task(${taskId}, ${workerId}, ${leaseSeconds}) as heartbeat_task`,
    'heartbeat_task',
  );
}

export async function finishTask(input: {
  taskId: string;
  workerId: string;
  status: TaskStatus;
  result?: Record<string, unknown>;
  error?: string;
}): Promise<boolean> {
  const result = input.result ? JSON.stringify(input.result) : null;
  return selectFlag(
    sql`select public.finish_task(
          ${input.taskId}, ${input.workerId}, ${input.status},
          ${result}::jsonb, ${input.error ?? null}
        ) as finish_task`,
    'finish_task',
  );
}

export async function resumeTask(
  taskId: string,
  userId: string,
  answer: Record<string, unknown>,
): Promise<boolean> {
  return selectFlag(
    sql`select public.resume_task(${taskId}, ${userId}, ${JSON.stringify(answer)}::jsonb) as resume_task`,
    'resume_task',
  );
}

export async function approveTask(
  taskId: string,
  userId: string,
  note?: string,
): Promise<boolean> {
  return selectFlag(
    sql`select public.approve_task(${taskId}, ${userId}, ${note ?? null}) as approve_task`,
    'approve_task',
  );
}

export async function cancelTask(taskId: string, userId: string): Promise<boolean> {
  return selectFlag(
    sql`select public.cancel_task(${taskId}, ${userId}) as cancel_task`,
    'cancel_task',
  );
}

export async function reclaimExpiredTasks(): Promise<number> {
  const rows = await selectRows<{ reclaim_expired_tasks: number }>(
    sql`select public.reclaim_expired_tasks() as reclaim_expired_tasks`,
  );
  return rows[0]?.reclaim_expired_tasks ?? 0;
}

/** Parks a task for a human: writes approval.reason + approval.details. */
export async function requestApproval(
  taskId: string,
  workerId: string,
  reason: string,
  details: ApprovalDetails,
): Promise<void> {
  await getDrizzle().execute(
    sql`select public.request_approval(
      ${taskId},
      ${workerId},
      ${reason},
      ${JSON.stringify(details)}::jsonb
    )`,
  );
}

/** Requeues with a linear backoff: 5s per attempt, capped at 60s. */
export async function retryTask(
  taskId: string,
  workerId: string,
  error: string,
  attempts: number,
): Promise<void> {
  const backoff = Math.min(60, 5 * attempts);
  await getDrizzle().execute(
    sql`select public.retry_task(${taskId}, ${workerId}, ${error}, ${backoff})`,
  );
}

export async function consumeRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<boolean> {
  return selectFlag(
    sql`select consume_rate_limit(${key}, ${limit}, ${windowSeconds}) as allowed`,
    'allowed',
  );
}

/** Reserves budget before an LLM call; false means the daily cap is spent. */
export async function reserveLlmTokens(
  userId: string,
  tokens: number,
  dailyBudget: number,
): Promise<boolean> {
  return selectFlag(
    sql`select public.reserve_llm_tokens(${userId}, ${tokens}, ${dailyBudget}) as reserved`,
    'reserved',
  );
}

/** Settles a reservation with real usage; always called, even on failure. */
export async function settleLlmTokens(
  userId: string,
  reserved: number,
  used: number,
): Promise<void> {
  await getDrizzle().execute(
    sql`select public.settle_llm_tokens(${userId}, ${reserved}, ${used})`,
  );
}
