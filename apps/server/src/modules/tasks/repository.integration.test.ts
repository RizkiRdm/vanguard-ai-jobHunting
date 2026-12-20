import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, getDb } from '../../lib/db.ts';
import {
  approveTask,
  cancelTask,
  claimNextTask,
  finishTask,
  heartbeatTask,
  insertTask,
  findTask,
  listTasks,
  reclaimExpiredTasks,
  resumeTask,
} from '../tasks/repository.ts';
import { requestApproval, retryTask } from '../../infrastructure/queue.ts';
import { insertJob, insertJobs, listJobsByTask } from '../jobs/repository.ts';
import { ensureUserRow, getProfile, mergeProfile, upsertProfile } from '../profile/repository.ts';
import { runMigrations } from '../../scripts/migrate.ts';

/**
 * Integration test for the SQL layer: ownership filters, atomic claiming, lease
 * guards and the approval flow. Needs a migrated Postgres with the Supabase auth
 * and storage objects present (see supabase/local-stub.sql), so it only runs when
 * TEST_DATABASE_URL is set.
 */
const databaseUrl = process.env.TEST_DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;

suite('task queue and repositories against Postgres', () => {
  const userA = randomUUID();
  const userB = randomUUID();

  beforeAll(async () => {
    process.env.DATABASE_URL = databaseUrl;
    process.env.SUPABASE_URL ??= 'https://test.supabase.co';
    process.env.SUPABASE_PUBLISHABLE_KEY ??= 'test';
    process.env.SUPABASE_SECRET_KEY ??= 'test';
    process.env.GEMINI_API_KEY ??= 'test';

    const sql = getDb();
    await runMigrations();
    for (const [id, email] of [
      [userA, 'a@example.com'],
      [userB, 'b@example.com'],
    ] as const) {
      await sql`insert into auth.users (id, email) values (${id}, ${email}) on conflict do nothing`;
      await ensureUserRow(id, email);
    }
  });

  afterAll(async () => {
    const sql = getDb();
    await sql`delete from public.tasks where user_id in (${userA}, ${userB})`;
    await sql`delete from public.user_profiles where user_id in (${userA}, ${userB})`;
    await sql`delete from public.llm_usage_log where user_id in (${userA}, ${userB})`;
    await sql`delete from public.budget_counters where user_id in (${userA}, ${userB})`;
    await sql`delete from public.users where id in (${userA}, ${userB})`;
    await sql`delete from auth.users where id in (${userA}, ${userB})`;
    await closeDb();
  });

  it('claims a task once and only for its owner', async () => {
    const created = await insertTask({
      userId: userA,
      type: 'discover',
      payload: { query: 'rust' },
    });

    expect(await findTask(userB, created.id)).toBeNull();
    expect((await listTasks(userB)).some((task) => task.id === created.id)).toBe(false);

    const claimed = await claimNextTask('worker-test', 60);
    expect(claimed?.id).toBe(created.id);
    // attempts counts failed executions; claiming alone does not consume one.
    expect(claimed?.attempts).toBe(0);

    const others = await claimNextTask('worker-other', 60);
    expect(others?.id).not.toBe(created.id);

    expect(await heartbeatTask(created.id, 'worker-other', 60)).toBe(false);
    expect(await heartbeatTask(created.id, 'worker-test', 60)).toBe(true);
    expect(
      await finishTask({ taskId: created.id, workerId: 'worker-other', status: 'succeeded' }),
    ).toBe(false);
    expect(
      await finishTask({ taskId: created.id, workerId: 'worker-test', status: 'succeeded' }),
    ).toBe(true);
  });

  it('records approval for the owner only', async () => {
    const task = await insertTask({ userId: userA, type: 'apply', payload: {} });
    await claimNextTask('worker-test', 60);
    await cancelTask(task.id, userA); // release the lease before parking another task
    const parked = await insertTask({ userId: userA, type: 'apply', payload: {} });
    expect((await claimNextTask('worker-test', 60))?.id).toBe(parked.id);

    expect(await approveTask(parked.id, userB)).toBe(false);
    expect(await cancelTask(parked.id, userB)).toBe(false);
    expect(await cancelTask(parked.id, userA)).toBe(true);
    expect(await resumeTask(parked.id, userA, { answer: 'x' })).toBe(false);
  });

  it('keeps jobs scoped to their owner', async () => {
    const task = await insertTask({ userId: userA, type: 'discover', payload: {} });
    const { job } = await insertJob({
      userId: userA,
      taskId: task.id,
      sourceUrl: 'https://example.com/jobs/1',
      title: 'Rust Developer',
    });

    expect(job.title).toBe('Rust Developer');
    expect((await listJobsByTask(userA, task.id)).map((row) => row.id)).toEqual([job.id]);
    expect(await listJobsByTask(userB, task.id)).toEqual([]);
  });

  it('insertJob deduplicates per user canonical URL, including concurrent writes', async () => {
    const sql = getDb();
    const first = await insertJob({
      userId: userA,
      sourceUrl: 'http://EXAMPLE.com/jobs/99?utm_source=ddg&id=7',
      title: 'Canonical',
    });
    expect(first.inserted).toBe(true);
    expect(first.job.source_url).toBe('http://example.com/jobs/99?id=7');

    const again = await insertJob({
      userId: userA,
      sourceUrl: 'http://example.com/jobs/99/?id=7#apply',
      title: 'Duplicate submission',
    });
    expect(again.inserted).toBe(false);
    expect(again.job.id).toBe(first.job.id);

    const otherUser = await insertJob({
      userId: userB,
      sourceUrl: 'https://example.com/jobs/99?id=7',
      title: 'Other user copy',
    });
    expect(otherUser.job.id).not.toBe(first.job.id);

    const batch = await insertJobs([
      { userId: userA, sourceUrl: 'http://example.com/jobs/99?id=7', title: 'Dup in batch' },
      { userId: userA, sourceUrl: 'https://example.com/jobs/101', title: 'New in batch' },
    ]);
    expect(batch.map((row) => row.title)).toEqual(['New in batch']);

    const [a, b] = await Promise.all([
      insertJob({
        userId: userA,
        sourceUrl: 'https://example.com/jobs/100?utm_medium=x',
        title: 'Race',
      }),
      insertJob({ userId: userA, sourceUrl: 'http://example.com/jobs/100/', title: 'Race' }),
    ]);
    expect(a.job.id).toBe(b.job.id);

    const rows = await sql<{ n: number }[]>`
      select count(*)::int as n from public.jobs
      where user_id = ${userA} and source_url = 'http://example.com/jobs/99?id=7'`;
    expect(rows[0]?.n).toBe(1);
  });

  it('upserts a profile and clears an emptied field', async () => {
    const saved = await upsertProfile(userA, {
      full_name: 'Ada',
      summary: 'Systems',
      skills: ['rust'],
    });
    expect(saved.skills).toEqual(['rust']);

    const cleared = await upsertProfile(userA, { full_name: 'Ada', skills: [] });
    expect(cleared.summary).toBeNull();
    expect((await getProfile(userA))?.full_name).toBe('Ada');

    const merged = await mergeProfile(userA, { full_name: '', summary: 'New', skills: ['go'] });
    expect(merged.full_name).toBe('Ada');
    expect(merged.summary).toBe('New');
    expect(merged.skills).toEqual(['go']);
  });

  it('counts only failed executions toward max_attempts, not claims or resumes', async () => {
    const sql = getDb();
    // Earlier tests leave queued tasks behind; claim order is by created_at.
    await sql`update public.tasks set status = 'cancelled' where user_id = ${userA} and status = 'queued'`;

    const task = await insertTask({ userId: userA, type: 'apply', payload: {}, maxAttempts: 2 });
    expect((await claimNextTask('worker-test', 60))?.attempts).toBe(0);

    await requestApproval(task.id, 'worker-test', 'needs input', { kind: 'input' });
    expect(await resumeTask(task.id, userA, { answer: 'x' })).toBe(true);
    expect((await claimNextTask('worker-test', 60))?.attempts).toBe(0);

    // attempts=0 makes queue.retryTask use zero backoff, keeping the retry claimable.
    await retryTask(task.id, 'worker-test', 'boom', 0);
    const afterFirst = await findTask(userA, task.id);
    expect(afterFirst?.status).toBe('queued');
    expect(afterFirst?.attempts).toBe(1);

    expect((await claimNextTask('worker-test', 60))?.id).toBe(task.id);
    await retryTask(task.id, 'worker-test', 'boom again', 0);
    const exhausted = await findTask(userA, task.id);
    expect(exhausted?.status).toBe('failed');
    expect(exhausted?.attempts).toBe(2);
  });

  it('counts a reclaimed crashed execution as a failed attempt', async () => {
    const sql = getDb();
    await sql`update public.tasks set status = 'cancelled' where user_id = ${userA} and status = 'queued'`;

    const task = await insertTask({
      userId: userA,
      type: 'discover',
      payload: {},
      maxAttempts: 2,
    });
    await claimNextTask('worker-test', 60);
    await sql`update public.tasks set lease_expires_at = now() - interval '1 second' where id = ${task.id}`;
    await reclaimExpiredTasks();
    const afterReclaim = await findTask(userA, task.id);
    expect(afterReclaim?.status).toBe('queued');
    expect(afterReclaim?.attempts).toBe(1);

    await sql`update public.tasks set next_run_at = now() where id = ${task.id}`;
    await claimNextTask('worker-test', 60);
    await sql`update public.tasks set lease_expires_at = now() - interval '1 second' where id = ${task.id}`;
    await reclaimExpiredTasks();
    const exhausted = await findTask(userA, task.id);
    expect(exhausted?.status).toBe('failed');
    expect(exhausted?.attempts).toBe(2);
  });
});
