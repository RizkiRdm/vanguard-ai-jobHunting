import { z } from 'zod';

export const HttpUrl = z
  .string()
  .url()
  .refine((value) => /^https?:\/\//i.test(value), 'URL must use http or https');

export const JobStatus = z.enum([
  'saved',
  'applied',
  'interview',
  'offer',
  'rejected',
  'withdrawn',
]);
export type JobStatus = z.infer<typeof JobStatus>;

export const WorkMode = z.enum(['remote', 'hybrid', 'onsite', 'unknown']);
export type WorkMode = z.infer<typeof WorkMode>;

export const JobSourceType = z.enum(['manual', 'url_import']);
export type JobSourceType = z.infer<typeof JobSourceType>;

export const Profile = z.object({
  id: z.string().uuid(),
  user_id: z.string().uuid(),
  full_name: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  summary: z.string().nullable(),
  target_role: z.string().nullable(),
  expected_salary: z.string().nullable(),
  skills: z.array(z.string()),
  experience_years: z.number().int().nullable(),
  location: z.string().nullable(),
  resume_path: z.string().nullable(),
  resume_filename: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type Profile = z.infer<typeof Profile>;

export const ProfileUpdate = z.object({
  full_name: z.string().max(255).optional(),
  email: z.string().email().max(255).optional(),
  phone: z.string().max(50).optional(),
  summary: z.string().max(4000).optional(),
  target_role: z.string().max(255).optional(),
  expected_salary: z.string().max(100).optional(),
  skills: z.array(z.string().max(100)).max(50).optional(),
  experience_years: z.number().int().min(0).max(80).optional(),
  location: z.string().max(255).optional(),
});
export type ProfileUpdate = z.infer<typeof ProfileUpdate>;

export const Job = z.object({
  id: z.string().uuid(),
  user_id: z.string().uuid(),
  task_id: z.string().uuid().nullable(),
  source_url: z.string(),
  title: z.string(),
  company: z.string().nullable(),
  location: z.string().nullable(),
  description: z.string().nullable(),
  status: JobStatus,
  work_mode: WorkMode,
  salary_text: z.string().nullable(),
  source_type: JobSourceType,
  raw_metadata: z.record(z.string(), z.unknown()).nullable(),
  notes: z.string().nullable(),
  applied_at: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type Job = z.infer<typeof Job>;

export const JobCreate = z.object({
  source_url: HttpUrl,
  title: z.string().trim().min(1).max(200),
  company: z.string().trim().max(200).nullable().optional(),
  location: z.string().trim().max(200).nullable().optional(),
  work_mode: WorkMode.default('unknown'),
  salary_text: z.string().trim().max(120).nullable().optional(),
  description: z.string().max(20000).nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
  status: JobStatus.default('saved'),
  source_type: JobSourceType.default('manual'),
  raw_metadata: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type JobCreate = z.infer<typeof JobCreate>;

export const JobUpdate = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  company: z.string().trim().max(200).nullable().optional(),
  location: z.string().trim().max(200).nullable().optional(),
  work_mode: WorkMode.optional(),
  salary_text: z.string().trim().max(120).nullable().optional(),
  description: z.string().max(20000).nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
  status: JobStatus.optional(),
});
export type JobUpdate = z.infer<typeof JobUpdate>;

export const JobImportRequest = z.object({
  url: HttpUrl,
});
export type JobImportRequest = z.infer<typeof JobImportRequest>;

export const JobImportPreview = z.object({
  source_url: HttpUrl,
  title: z.string().nullable(),
  company: z.string().nullable(),
  location: z.string().nullable(),
  work_mode: WorkMode,
  salary_text: z.string().nullable(),
  description: z.string().nullable(),
  raw_metadata: z.record(z.string(), z.unknown()).nullable(),
  extractor: z.enum(['jsonld', 'meta', 'fallback']),
});
export type JobImportPreview = z.infer<typeof JobImportPreview>;

export const JobMatchResult = z.object({
  matched_skills: z.array(z.string()),
  missing_skills: z.array(z.string()),
  role_match: z.enum(['matched', 'unmatched', 'unknown']),
  location_match: z.enum(['matched', 'remote', 'unmatched', 'unknown']),
  evidence: z.array(z.string()),
});
export type JobMatchResult = z.infer<typeof JobMatchResult>;

export const JobDetailResponse = z.object({
  job: Job,
  match: JobMatchResult.nullable(),
});
export type JobDetailResponse = z.infer<typeof JobDetailResponse>;

/** Resume uploads: private Supabase Storage bucket, PDF only, 10 MB cap. */
export const RESUME_MAX_BYTES = 10 * 1024 * 1024;
export const RESUME_MIME = 'application/pdf';
export const RESUME_BUCKET = 'resumes';

export const ResumeUploadResponse = z.object({
  path: z.string(),
  filename: z.string().nullable(),
});
export type ResumeUploadResponse = z.infer<typeof ResumeUploadResponse>;

export const ApiError = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
});
export type ApiError = z.infer<typeof ApiError>;

export const ok = <T>(data: T) => ({ status: 'success' as const, data });
