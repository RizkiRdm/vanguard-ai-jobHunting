import { Hono } from 'hono';
import { z } from 'zod';
import {
  JobCreate,
  JobImportRequest,
  JobStatus,
  JobUpdate,
  WorkMode,
  ok,
} from '@vanguard/contracts';
import { importJobFromUrl } from '../../infrastructure/http/job-import.ts';
import { AppError } from '../../lib/errors.ts';
import { requireAuth } from '../../middleware/auth.ts';
import { rateLimit } from '../../middleware/rateLimit.ts';
import type { AppEnv } from '../../types.ts';
import * as profileRepo from '../profile/repository.ts';
import { matchJobToProfile } from './matcher.ts';
import * as repo from './repository.ts';

const JobIdParams = z.object({ jobId: z.string().uuid() });
const ListQuery = z.object({
  status: JobStatus.optional(),
  work_mode: WorkMode.optional(),
  q: z.string().max(200).optional(),
});

export const jobsRouter = new Hono<AppEnv>();

jobsRouter.use('*', requireAuth);

jobsRouter.get('/', async (c) => {
  const query = ListQuery.parse({
    status: c.req.query('status') || undefined,
    work_mode: c.req.query('work_mode') || undefined,
    q: c.req.query('q') || undefined,
  });
  const list = await repo.listJobs(c.get('user').id, {
    status: query.status,
    workMode: query.work_mode,
    q: query.q,
  });
  return c.json(ok(list));
});

jobsRouter.post('/import', rateLimit({ scope: 'import' }), async (c) => {
  const { url } = JobImportRequest.parse(await c.req.json());
  const preview = await importJobFromUrl(url);
  return c.json(ok(preview));
});

jobsRouter.post('/', async (c) => {
  const body = JobCreate.parse(await c.req.json());
  const result = await repo.createJob(c.get('user').id, body);
  return c.json(ok(result), result.duplicate ? 200 : 201);
});

jobsRouter.get('/:jobId', async (c) => {
  const { jobId } = JobIdParams.parse(c.req.param());
  const userId = c.get('user').id;
  const job = await repo.getJobById(userId, jobId);
  if (!job) throw AppError.notFound('Job not found');

  const profile = await profileRepo.getProfile(userId);
  const match = profile ? matchJobToProfile(job, profile) : null;
  return c.json(ok({ job, match }));
});

jobsRouter.patch('/:jobId', async (c) => {
  const { jobId } = JobIdParams.parse(c.req.param());
  const patch = JobUpdate.parse(await c.req.json());
  const updated = await repo.updateJob(c.get('user').id, jobId, patch);
  if (!updated) throw AppError.notFound('Job not found');
  return c.json(ok(updated));
});

jobsRouter.delete('/:jobId', async (c) => {
  const { jobId } = JobIdParams.parse(c.req.param());
  const deleted = await repo.deleteJob(c.get('user').id, jobId);
  if (!deleted) throw AppError.notFound('Job not found');
  return c.json(ok({ deleted: true }));
});
