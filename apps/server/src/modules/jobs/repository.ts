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
 * index: https scheme, lowercase host, no fragment, no default port, no
 * trailing path slash, known tracking params removed. Path case, query
 * values and parameter order are preserved, so different jobs never merge
 * merely for looking similar. Throws on malformed input (fail loud).
 * Migration 20260101000007 mirrors these rules in SQL for existing rows.
 */
export function canonicalizeJobUrl(raw: string): string {
  const url = new URL(raw);
  url.protocol = 'https:';
  url.hash = '';
  for (const key of new Set(url.searchParams.keys())) {
    if (TRACKING_PARAMS.has(key.toLowerCase())) url.searchParams.delete(key);
  }
  if (url.pathname.length > 1) {
    url.pathname = url.pathname.replace(/\/+$/, '');
  }
  return url.href;
}

export async function insertJob(input: {
  userId: string;
  taskId?: string | null;
  sourceUrl: string;
  title: string;
  company?: string | null;
  location?: string | null;
  description?: string | null;
}): Promise<Job> {
  const canonicalUrl = canonicalizeJobUrl(input.sourceUrl);
  const db = getDrizzle();
  const rows = await db
    .insert(jobs)
    .values({
      user_id: input.userId,
      task_id: input.taskId ?? null,
      source_url: canonicalUrl,
      title: input.title,
      company: input.company ?? null,
      location: input.location ?? null,
      description: input.description ?? null,
    })
    .onConflictDoNothing({ target: [jobs.user_id, jobs.source_url] })
    .returning();
  const row = rows[0];
  if (row) return mapJob(row);

  // Same canonical URL already stored for this user (task retry or a
  // concurrent discovery write): return the existing row, never a duplicate.
  const existing = await db
    .select()
    .from(jobs)
    .where(and(eq(jobs.user_id, input.userId), eq(jobs.source_url, canonicalUrl)))
    .limit(1);
  const found = existing[0];
  if (!found) throw new Error('Failed to insert job');
  return mapJob(found);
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
    .orderBy(desc(jobs.created_at));
  return rows.map(mapJob);
}
