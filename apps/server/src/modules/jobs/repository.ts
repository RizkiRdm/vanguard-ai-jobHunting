import type { Job } from '@vanguard/contracts';
import { and, desc, eq } from 'drizzle-orm';
import { jobs, type JobRow } from '../../db/schema.ts';
import { getDrizzle } from '../../lib/db.ts';

function mapJob(row: JobRow): Job {
  return {
    id: row.id,
    user_id: row.user_id,
    task_id: row.task_id,
    source_url: row.source_url,
    title: row.title,
    company: row.company,
    location: row.location,
    description: row.description,
    created_at: new Date(row.created_at).toISOString(),
  };
}

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'fbclid',
  'gclid',
  'gclsrc',
  'dclid',
  'msclkid',
  'igshid',
  'mc_cid',
  'mc_eid',
  'ref',
  'ref_src',
]);

/**
 * Canonical identity for a job URL under the (user_id, source_url) unique
 * index: scheme preserved (http and https listings stay distinct), lowercase
 * host, no fragment, no default port, no trailing path slash, known tracking
 * params removed, remaining params sorted by name. Path case and query values
 * are preserved, so different jobs never merge merely for looking similar.
 * Throws on malformed input (fail loud).
 * shortcut: rows stored before this change keep https-forced URLs, so an http
 * twin of an old https row can duplicate; upgrade with a dedup migration if
 * duplicates are observed.
 */
export function canonicalizeJobUrl(raw: string): string {
  const url = new URL(raw);
  url.hash = '';
  for (const key of new Set(url.searchParams.keys())) {
    if (TRACKING_PARAMS.has(key.toLowerCase())) url.searchParams.delete(key);
  }
  url.searchParams.sort();
  if (url.pathname.length > 1) {
    url.pathname = url.pathname.replace(/\/+$/, '');
  }
  return url.href;
}

export interface InsertJobInput {
  userId: string;
  taskId?: string | null;
  sourceUrl: string;
  title: string;
  company?: string | null;
  location?: string | null;
  description?: string | null;
}

/** Inserts all rows in one statement; returns only newly inserted jobs. */
export async function insertJobs(inputs: InsertJobInput[]): Promise<Job[]> {
  if (inputs.length === 0) return [];
  const rows = await getDrizzle()
    .insert(jobs)
    .values(
      inputs.map((input) => ({
        user_id: input.userId,
        task_id: input.taskId ?? null,
        source_url: canonicalizeJobUrl(input.sourceUrl),
        title: input.title,
        company: input.company ?? null,
        location: input.location ?? null,
        description: input.description ?? null,
      })),
    )
    .onConflictDoNothing({ target: [jobs.user_id, jobs.source_url] })
    .returning();
  return rows.map(mapJob);
}

/**
 * Single insert reporting whether the row is new: discovery counts and lists
 * only rows inserted by the current task, never pre-existing duplicates.
 */
export async function insertJob(input: InsertJobInput): Promise<{ job: Job; inserted: boolean }> {
  const inserted = await insertJobs([input]);
  const row = inserted[0];
  if (row) return { job: row, inserted: true };

  // Same canonical URL already stored for this user (task retry or a
  // concurrent discovery write): return the existing row, never a duplicate.
  const db = getDrizzle();
  const existing = await db
    .select()
    .from(jobs)
    .where(
      and(eq(jobs.user_id, input.userId), eq(jobs.source_url, canonicalizeJobUrl(input.sourceUrl))),
    )
    .limit(1);
  const found = existing[0];
  if (!found) throw new Error('Failed to insert job');
  return { job: mapJob(found), inserted: false };
}

export async function listJobs(userId: string, limit = 100): Promise<Job[]> {
  const rows = await getDrizzle()
    .select()
    .from(jobs)
    .where(eq(jobs.user_id, userId))
    .orderBy(desc(jobs.created_at))
    .limit(limit);
  return rows.map(mapJob);
}

export async function listJobsByTask(userId: string, taskId: string): Promise<Job[]> {
  const rows = await getDrizzle()
    .select()
    .from(jobs)
    .where(and(eq(jobs.user_id, userId), eq(jobs.task_id, taskId)))
    .orderBy(desc(jobs.created_at))
    .limit(100);
  return rows.map(mapJob);
}
