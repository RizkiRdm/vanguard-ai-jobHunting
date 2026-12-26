import { z } from 'zod';

export const HttpUrl = z
  .string()
  .url()
  .refine((value) => /^https?:\/\//i.test(value), 'URL must use http or https');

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
  created_at: z.string(),
});
export type Job = z.infer<typeof Job>;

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
