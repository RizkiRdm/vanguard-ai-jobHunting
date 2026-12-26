import { fail } from '@sveltejs/kit';
import {
  JobCreate,
  JobImportRequest,
  JobStatus,
  JobUpdate,
  WorkMode,
  type Job,
  type JobImportPreview,
} from '@vanguard/contracts';
import { callApi, toAction } from '../../lib/server/api';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  const statusParam = url.searchParams.get('status') ?? '';
  const workModeParam = url.searchParams.get('work_mode') ?? '';
  const q = url.searchParams.get('q') ?? '';

  const query = new URLSearchParams();
  if (JobStatus.safeParse(statusParam).success) query.set('status', statusParam);
  if (WorkMode.safeParse(workModeParam).success) query.set('work_mode', workModeParam);
  if (q.trim()) query.set('q', q.trim());

  const qs = query.toString();
  const jobsResult = await callApi<Job[]>(locals, `/jobs${qs ? `?${qs}` : ''}`);

  return {
    jobs: jobsResult.ok ? jobsResult.data : [],
    jobsError: jobsResult.ok ? null : jobsResult.message,
    filters: {
      status: statusParam,
      work_mode: workModeParam,
      q,
    },
  };
};

export const actions: Actions = {
  importUrl: async ({ request, locals }) => {
    const form = await request.formData();
    const url = String(form.get('url') ?? '').trim();
    const parsed = JobImportRequest.safeParse({ url });
    if (!parsed.success) {
      return fail(400, { error: 'Enter a valid http(s) job posting URL.', importUrl: url });
    }

    const result = await callApi<JobImportPreview>(locals, '/jobs/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(parsed.data),
    });
    if (!result.ok) return toAction(result);
    return { imported: result.data };
  },

  create: async ({ request, locals }) => {
    const form = await request.formData();
    const text = (name: string) => {
      const value = form.get(name);
      return typeof value === 'string' && value.trim() ? value.trim() : undefined;
    };

    const rawMetaText = text('raw_metadata');
    let rawMetadata: Record<string, unknown> | undefined;
    if (rawMetaText) {
      try {
        const parsedMeta: unknown = JSON.parse(rawMetaText);
        if (parsedMeta && typeof parsedMeta === 'object' && !Array.isArray(parsedMeta)) {
          rawMetadata = parsedMeta as Record<string, unknown>;
        }
      } catch {
        // Ignore invalid hidden metadata JSON.
      }
    }

    const parsed = JobCreate.safeParse({
      source_url: text('source_url'),
      title: text('title'),
      company: text('company'),
      location: text('location'),
      work_mode: text('work_mode') ?? 'unknown',
      salary_text: text('salary_text'),
      description: text('description'),
      notes: text('notes'),
      status: text('status') ?? 'saved',
      source_type: text('source_type') ?? 'manual',
      raw_metadata: rawMetadata,
    });

    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return fail(400, { error: `${issue?.path.join('.') || 'job'}: ${issue?.message}` });
    }

    const result = await callApi<{ job: Job; duplicate: boolean }>(locals, '/jobs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(parsed.data),
    });
    if (!result.ok) return toAction(result);
    return { created: result.data.job.id, duplicate: result.data.duplicate };
  },

  updateStatus: async ({ request, locals }) => {
    const form = await request.formData();
    const jobId = String(form.get('job_id') ?? '');
    const status = String(form.get('status') ?? '');
    const parsed = JobUpdate.safeParse({ status });
    if (!jobId || !parsed.success) {
      return fail(400, { error: 'Invalid job status update.' });
    }

    const result = await callApi<Job>(locals, `/jobs/${encodeURIComponent(jobId)}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(parsed.data),
    });
    if (!result.ok) return toAction(result);
    return { statusUpdated: result.data.id };
  },
};
