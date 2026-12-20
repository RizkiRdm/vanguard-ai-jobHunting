import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { RESUME_MAX_BYTES, ok } from '@vanguard/contracts';
import { AppError } from '../../lib/errors.ts';
import { requireAuth } from '../../middleware/auth.ts';
import { rateLimit } from '../../middleware/rateLimit.ts';
import type { AppEnv } from '../../types.ts';
import * as service from './service.ts';

export const resumesRouter = new Hono<AppEnv>();

resumesRouter.use('*', requireAuth);
// formData() buffers the upload, so cap the request before it is read.
resumesRouter.post(
  '*',
  bodyLimit({
    maxSize: RESUME_MAX_BYTES + 64 * 1024,
    onError: (c) =>
      c.json({ error: { code: 'payload_too_large', message: 'Upload too large' } }, 413),
  }),
);

// Each upload triggers AI extraction, so cap it per user.
resumesRouter.post(
  '/',
  rateLimit({ limit: 10, windowSeconds: 3600, scope: 'resume-upload' }),
  async (c) => {
    const user = c.get('user');
    const form = await c.req.formData().catch(() => null);
    if (!form) throw AppError.badRequest('Expected multipart/form-data body');

    const file = form.get('file');
    if (!(file instanceof File)) throw AppError.badRequest('Missing "file" field');

    const data = await service.uploadResume(user, file);
    return c.json(ok(data), 201);
  },
);

resumesRouter.get('/', async (c) => {
  const user = c.get('user');
  const data = await service.getResumeSignedUrl(user.id);
  return c.json(ok(data));
});

resumesRouter.delete('/', async (c) => {
  const user = c.get('user');
  await service.deleteResume(user.id);
  return c.json(ok({ deleted: true }));
});
