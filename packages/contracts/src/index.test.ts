import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import {
  HttpUrl,
  JobCreate,
  JobImportRequest,
  JobStatus,
  JobUpdate,
  ProfileUpdate,
  ResumeUploadResponse,
} from './index.ts';

describe('HttpUrl', () => {
  it('accepts http and https URLs', () => {
    expect(HttpUrl.parse('https://example.com/jobs/1')).toBe('https://example.com/jobs/1');
    expect(HttpUrl.parse('http://example.com/jobs/1')).toBe('http://example.com/jobs/1');
  });

  it('rejects non-http URLs', () => {
    expect(() => HttpUrl.parse('ftp://example.com/file')).toThrow(ZodError);
    expect(() => HttpUrl.parse('not-a-url')).toThrow(ZodError);
  });
});

describe('Job contracts', () => {
  it('validates JobCreate defaults and required fields', () => {
    const parsed = JobCreate.parse({
      source_url: 'https://example.com/jobs/1',
      title: 'Backend Engineer',
    });
    expect(parsed.status).toBe('saved');
    expect(parsed.work_mode).toBe('unknown');
    expect(parsed.source_type).toBe('manual');
  });

  it('validates JobStatus and JobUpdate', () => {
    expect(JobStatus.parse('interview')).toBe('interview');
    expect(() => JobStatus.parse('waiting_for_user')).toThrow(ZodError);
    expect(JobUpdate.parse({ status: 'applied', notes: 'Submitted manually' })).toEqual({
      status: 'applied',
      notes: 'Submitted manually',
    });
  });

  it('validates JobImportRequest URL', () => {
    expect(JobImportRequest.parse({ url: 'https://example.com/jobs/1' })).toEqual({
      url: 'https://example.com/jobs/1',
    });
    expect(() => JobImportRequest.parse({ url: 'file:///etc/passwd' })).toThrow(ZodError);
  });
});

describe('ProfileUpdate', () => {
  it('accepts valid profile fields', () => {
    expect(
      ProfileUpdate.parse({
        full_name: 'Jane Doe',
        skills: ['TypeScript', 'PostgreSQL'],
        experience_years: 5,
      }),
    ).toEqual({
      full_name: 'Jane Doe',
      skills: ['TypeScript', 'PostgreSQL'],
      experience_years: 5,
    });
  });
});

describe('ResumeUploadResponse', () => {
  it('accepts path and filename without AI extraction payload', () => {
    expect(ResumeUploadResponse.parse({ path: 'u/1.pdf', filename: 'cv.pdf' })).toEqual({
      path: 'u/1.pdf',
      filename: 'cv.pdf',
    });
  });
});
