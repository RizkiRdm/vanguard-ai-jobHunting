import { fail, redirect } from '@sveltejs/kit';
import { JobUpdate, type Job, type JobDetailResponse } from '@vanguard/contracts';
import { callApi, toAction, unwrap } from '../../../lib/server/api';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
  const detail = unwrap(
    await callApi<JobDetailResponse>(locals, `/jobs/${encodeURIComponent(params.id)}`),
  );
  return {
    job: detail.job,
    match: detail.match,
  };
};

export const actions: Actions = {
  update: async ({ request, locals, params }) => {
    const form = await request.formData();
    const text = (name: string) => {
      const value = form.get(name);
      return typeof value === 'string' ? value.trim() : undefined;
    };

    const parsed = JobUpdate.safeParse({
      title: text('title'),
      company: text('company') || null,
      location: text('location') || null,
      work_mode: text('work_mode'),
      salary_text: text('salary_text') || null,
      description: text('description') || null,
      notes: text('notes') || null,
      status: text('status'),
    });

    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return fail(400, { error: `${issue?.path.join('.') || 'field'}: ${issue?.message}` });
    }

    const result = await callApi<Job>(locals, `/jobs/${encodeURIComponent(params.id)}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(parsed.data),
    });
    if (!result.ok) return toAction(result);
    return { saved: true };
  },

  delete: async ({ locals, params }) => {
    const result = await callApi<{ deleted: boolean }>(
      locals,
      `/jobs/${encodeURIComponent(params.id)}`,
      { method: 'DELETE' },
    );
    if (!result.ok) return toAction(result);
    redirect(303, '/dashboard');
  },
};
