import type { Task, TaskStatus, TaskType } from '@vanguard/contracts';
import { and, desc, eq } from 'drizzle-orm';
import type { TaskRow } from '../../db/schema.ts';
import { tasks } from '../../db/schema.ts';
import * as queue from '../../infrastructure/queue.ts';
import { getDrizzle } from '../../lib/db.ts';
import { AppError } from '../../lib/errors.ts';

function toIso(value: Date | null): string | null {
  return value ? new Date(value).toISOString() : null;
}

/** Maps a raw queue row to the wire Task shape. */
export function mapTask(row: TaskRow): Task {
  return {
    id: row.id,
    user_id: row.user_id,
    parent_id: row.parent_id,
    type: row.type,
    status: row.status,
    payload: row.payload ?? {},
    result: row.result ?? null,
    error: row.error,
    approval: row.approval ?? null,
    attempts: row.attempts,
    max_attempts: row.max_attempts,
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
    started_at: toIso(row.started_at),
    finished_at: toIso(row.finished_at),
  };
}

export async function insertTask(input: {
  userId: string;
  type: TaskType;
  payload?: Record<string, unknown>;
  parentId?: string | null;
  maxAttempts?: number;
}): Promise<Task> {
  const rows = await getDrizzle()
    .insert(tasks)
    .values({
      user_id: input.userId,
      parent_id: input.parentId ?? null,
      type: input.type,
      payload: input.payload ?? {},
      status: 'queued',
      max_attempts: input.maxAttempts ?? 3,
    })
    .returning();
  const row = rows[0];
  if (!row) throw AppError.internal('Failed to create task');
  return mapTask(row);
}

export async function listTasks(userId: string, limit = 50): Promise<Task[]> {
  const rows = await getDrizzle()
    .select()
    .from(tasks)
    .where(eq(tasks.user_id, userId))
    .orderBy(desc(tasks.created_at))
    .limit(limit);
  return rows.map(mapTask);
}

export async function findTask(userId: string, taskId: string): Promise<Task | null> {
  const rows = await getDrizzle()
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.user_id, userId)))
    .limit(1);
  const row = rows[0];
  return row ? mapTask(row) : null;
}

export async function claimNextTask(workerId: string, leaseSeconds: number): Promise<Task | null> {
  const row = await queue.claimTaskRow(workerId, leaseSeconds);
  return row ? mapTask(row) : null;
}

export async function heartbeatTask(
  taskId: string,
  workerId: string,
  leaseSeconds: number,
): Promise<boolean> {
  return queue.heartbeatTask(taskId, workerId, leaseSeconds);
}

export async function finishTask(input: {
  taskId: string;
  workerId: string;
  status: TaskStatus;
  result?: Record<string, unknown>;
  error?: string;
}): Promise<boolean> {
  return queue.finishTask(input);
}

export async function resumeTask(
  taskId: string,
  userId: string,
  answer: Record<string, unknown>,
): Promise<boolean> {
  return queue.resumeTask(taskId, userId, answer);
}

export async function approveTask(taskId: string, userId: string, note?: string): Promise<boolean> {
  return queue.approveTask(taskId, userId, note);
}

export async function cancelTask(taskId: string, userId: string): Promise<boolean> {
  return queue.cancelTask(taskId, userId);
}

export async function reclaimExpiredTasks(): Promise<number> {
  return queue.reclaimExpiredTasks();
}
