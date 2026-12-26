import type { Job } from '@vanguard/contracts';
import { callApi } from '../../lib/server/api';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
  const jobsResult = await callApi<Job[]>(locals, '/jobs');
  return {
    jobs: jobsResult.ok ? jobsResult.data : [],
    jobsError: jobsResult.ok ? null : jobsResult.message,
  };
};
