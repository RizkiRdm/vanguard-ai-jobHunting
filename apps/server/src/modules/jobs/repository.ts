import type { Job, JobCreate, JobStatus, JobUpdate, WorkMode } from '@vanguard/contracts';
import { and, desc, eq, ilike, or, type SQL } from 'drizzle-orm';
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
    status: row.status as JobStatus,
    work_mode: row.work_mode as WorkMode,
    salary_text: row.salary_text,
    source_type: row.source_type as Job['source_type'],
    raw_metadata: row.raw_metadata ?? null,
    notes: row.notes,
    applied_at: row.applied_at ? new Date(row.applied_at).toISOString() : null,
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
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
 * index: scheme preserved, lowercase host, no fragment, no default port, no
 * trailing path slash, known tracking params removed, remaining params sorted
 * by name. Throws on malformed input (fail loud).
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

export interface ListJobsFilters {
  status?: JobStatus;
  workMode?: WorkMode;
  q?: string;
  limit?: number;
}

export async function listJobs(userId: string, filters: ListJobsFilters = {}): Promise<Job[]> {
  const conditions: SQL[] = [eq(jobs.user_id, userId)];

  if (filters.status) {
    conditions.push(eq(jobs.status, filters.status));
  }
  if (filters.workMode) {
    conditions.push(eq(jobs.work_mode, filters.workMode));
  }
  if (filters.q?.trim()) {
    const pattern = `%${filters.q.trim()}%`;
    const searchCond = or(
      ilike(jobs.title, pattern),
      ilike(jobs.company, pattern),
      ilike(jobs.location, pattern),
      ilike(jobs.description, pattern),
    );
    if (searchCond) conditions.push(searchCond);
  }

  const rows = await getDrizzle()
    .select()
    .from(jobs)
    .where(and(...conditions))
    .orderBy(desc(jobs.updated_at), desc(jobs.created_at))
    .limit(filters.limit ?? 100);

  return rows.map(mapJob);
}

export async function getJobById(userId: string, jobId: string): Promise<Job | null> {
  const rows = await getDrizzle()
    .select()
    .from(jobs)
    .where(and(eq(jobs.user_id, userId), eq(jobs.id, jobId)))
    .limit(1);
  return rows[0] ? mapJob(rows[0]) : null;
}

export async function createJob(
  userId: string,
  input: JobCreate,
): Promise<{ job: Job; duplicate: boolean }> {
  const canonicalUrl = canonicalizeJobUrl(input.source_url);
  const appliedAt = input.status === 'applied' ? new Date() : null;

  const inserted = await getDrizzle()
    .insert(jobs)
    .values({
      user_id: userId,
      source_url: canonicalUrl,
      title: input.title,
      company: input.company ?? null,
      location: input.location ?? null,
      work_mode: input.work_mode ?? 'unknown',
      salary_text: input.salary_text ?? null,
      description: input.description ?? null,
      notes: input.notes ?? null,
      status: input.status ?? 'saved',
      source_type: input.source_type ?? 'manual',
      raw_metadata: input.raw_metadata ?? null,
      applied_at: appliedAt,
    })
    .onConflictDoNothing({ target: [jobs.user_id, jobs.source_url] })
    .returning();

  if (inserted[0]) {
    return { job: mapJob(inserted[0]), duplicate: false };
  }

  const existing = await getDrizzle()
    .select()
    .from(jobs)
    .where(and(eq(jobs.user_id, userId), eq(jobs.source_url, canonicalUrl)))
    .limit(1);
  if (!existing[0]) {
    throw new Error('Failed to create or fetch job entry');
  }
  return { job: mapJob(existing[0]), duplicate: true };
}

export async function updateJob(
  userId: string,
  jobId: string,
  patch: JobUpdate,
): Promise<Job | null> {
  const existing = await getJobById(userId, jobId);
  if (!existing) return null;

  const nextStatus = patch.status ?? existing.status;
  const appliedAt =
    nextStatus === 'applied' && !existing.applied_at
      ? new Date()
      : existing.applied_at
        ? new Date(existing.applied_at)
        : null;

  const rows = await getDrizzle()
    .update(jobs)
    .set({
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.company !== undefined ? { company: patch.company } : {}),
      ...(patch.location !== undefined ? { location: patch.location } : {}),
      ...(patch.work_mode !== undefined ? { work_mode: patch.work_mode } : {}),
      ...(patch.salary_text !== undefined ? { salary_text: patch.salary_text } : {}),
      ...(patch.description !== undefined ? { description: patch.description } : {}),
      ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
      ...(patch.status !== undefined ? { status: patch.status } : {}),
      applied_at: appliedAt,
    })
    .where(and(eq(jobs.user_id, userId), eq(jobs.id, jobId)))
    .returning();

  return rows[0] ? mapJob(rows[0]) : null;
}

export async function deleteJob(userId: string, jobId: string): Promise<boolean> {
  const deleted = await getDrizzle()
    .delete(jobs)
    .where(and(eq(jobs.user_id, userId), eq(jobs.id, jobId)))
    .returning({ id: jobs.id });
  return deleted.length > 0;
}
