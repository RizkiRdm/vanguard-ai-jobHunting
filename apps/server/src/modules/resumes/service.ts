import {
  RESUME_BUCKET,
  RESUME_MAX_BYTES,
  RESUME_MIME,
  type ProfileUpdate,
} from '@vanguard/contracts';
import { generateJson } from '../../infrastructure/ai/generate.ts';
import {
  ResumeProfileExtraction,
  RESUME_PARSE_SYSTEM_PROMPT,
} from '../../infrastructure/ai/prompts.ts';
import { AppError } from '../../lib/errors.ts';
import { logger } from '../../lib/logger.ts';
import { getAdminClient } from '../../lib/supabase.ts';
import * as profileRepo from '../profile/repository.ts';

/** A PDF always starts with this marker; the client-supplied MIME type alone is not trusted. */
const PDF_MAGIC = '%PDF-';

export interface ResumeUploadResult {
  path: string;
  filename: string;
  extractedProfile?: ProfileUpdate;
}

export interface ResumeSignedUrlResult {
  url: string;
  filename: string | null;
  expires_in: number;
}

export async function uploadResume(
  user: { id: string; email?: string | null },
  file: File,
): Promise<ResumeUploadResult> {
  if (file.size === 0) throw AppError.badRequest('Uploaded file is empty');
  if (file.size > RESUME_MAX_BYTES) {
    throw AppError.payloadTooLarge(`Resume must be smaller than ${RESUME_MAX_BYTES} bytes`);
  }
  if (file.type && file.type !== RESUME_MIME) {
    throw AppError.unsupportedMedia('Only PDF resumes are accepted');
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const header = new TextDecoder('latin1').decode(bytes.subarray(0, 5));
  if (header !== PDF_MAGIC) {
    throw AppError.unsupportedMedia('File content is not a valid PDF');
  }

  // Object name is server generated, so a user cannot escape their own folder.
  const objectPath = `${user.id}/${crypto.randomUUID()}.pdf`;

  const admin = getAdminClient();
  const { error } = await admin.storage
    .from(RESUME_BUCKET)
    .upload(objectPath, bytes, { contentType: RESUME_MIME, upsert: true });

  if (error) {
    logger.error('resume_upload_failed', { userId: user.id, error: error.message });
    throw AppError.internal('Failed to store resume');
  }

  const previous = await profileRepo.getProfile(user.id);
  await profileRepo.ensureUserRow(user.id, user.email ?? null);
  await profileRepo.setResume(user.id, objectPath, file.name || 'resume.pdf');

  // Replace, don't accumulate: drop the file this one superseded.
  if (previous?.resume_path && previous.resume_path !== objectPath) {
    await admin.storage.from(RESUME_BUCKET).remove([previous.resume_path]);
  }

  let extractedProfile: ProfileUpdate | undefined;
  try {
    const base64 = Buffer.from(bytes).toString('base64');
    const extracted = await generateJson({
      role: 'extraction',
      prompt: 'Extract candidate profile details from this resume document.',
      system: RESUME_PARSE_SYSTEM_PROMPT,
      schema: ResumeProfileExtraction,
      userId: user.id,
      pdfBase64: base64,
    });
    if (extracted && Object.values(extracted).some((v) => v !== undefined && v !== null)) {
      await profileRepo.mergeProfile(user.id, extracted);
      extractedProfile = extracted;
    }
  } catch (err) {
    logger.warn('resume_extraction_skipped_or_failed', {
      userId: user.id,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  return {
    path: objectPath,
    filename: file.name,
    extractedProfile,
  };
}

export async function getResumeSignedUrl(userId: string): Promise<ResumeSignedUrlResult> {
  const profile = await profileRepo.getProfile(userId);
  if (!profile?.resume_path) throw AppError.notFound('No resume uploaded');

  const { data, error } = await getAdminClient()
    .storage.from(RESUME_BUCKET)
    .createSignedUrl(profile.resume_path, 60);

  if (error || !data?.signedUrl) {
    throw AppError.internal('Failed to create signed URL');
  }

  return { url: data.signedUrl, filename: profile.resume_filename, expires_in: 60 };
}

export async function deleteResume(userId: string): Promise<void> {
  const profile = await profileRepo.getProfile(userId);
  if (!profile?.resume_path) throw AppError.notFound('No resume uploaded');

  await getAdminClient().storage.from(RESUME_BUCKET).remove([profile.resume_path]);
  await profileRepo.setResume(userId, null, null);
}
