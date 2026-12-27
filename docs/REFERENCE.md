# Reference

Exact names, shapes, and values. If this file and the code disagree, the
code wins. Fix this file in the same change.

## Bun scripts

| Script               | Runs                                                     |
| -------------------- | -------------------------------------------------------- |
| `bun run dev:web`    | SvelteKit dev server (`:5173`)                           |
| `bun run dev:server` | Hono API dev server (`:8000`)                            |
| `bun run dev:all`    | `scripts/dev.sh` (both processes)                        |
| `bun run db:migrate` | Applies `supabase/migrations/*.sql` in order             |
| `bun run check`      | typecheck → lint → format:check → test → build (CI gate) |
| `bun run test:e2e`   | Playwright specs in `e2e/`                               |
| `bun run doctor`     | Toolchain, env names, lockfile, migrations (names only)  |

## Environment variables

Server (`apps/server/src/config/env.ts`, Zod-validated, fail-fast):

| Variable                    | Required | Notes                                              |
| --------------------------- | -------- | -------------------------------------------------- |
| `DATABASE_URL`              | yes      | Supabase pooler `:6543`; `prepare: false` in code  |
| `SUPABASE_URL`              | yes      | Project URL                                        |
| `SUPABASE_PUBLISHABLE_KEY`  | yes      | Publishable key                                    |
| `SUPABASE_SECRET_KEY`       | yes      | Server only; bypasses RLS, so code filters by user |
| `SUPABASE_JWKS_URL`         | yes      | Token verification keys                            |
| `API_PORT`                  | no       | Default `8000`                                     |
| `NODE_ENV`, `LOG_LEVEL`     | no       | Runtime/log settings                               |
| `WEB_ORIGIN`                | no       | CORS origin                                        |
| `RATE_LIMIT_MAX`            | no       | Default `30` per window                            |
| `RATE_LIMIT_WINDOW_SECONDS` | no       | Default `60`                                       |

Web (`apps/web/src/env.ts`): `SUPABASE_URL` and
`SUPABASE_PUBLISHABLE_KEY` (public), `API_BASE_URL` (server-only). All three
are required at build and start.

No AI provider variables exist in the current product. Variables for removed
AI features (`AI_DECISION_MODEL`, `AI_EXTRACTION_MODEL`) are rejected by
ignorance: nothing reads them.

## HTTP API

Success envelope: `{ "status": "success", "data": … }` (`ok()` in
`packages/contracts`). Errors: `{ "status": "error", "error": … }` shape via
`ApiError`. All routes below except health require a verified Supabase
bearer token; the user id comes from the token.

| Method & path                     | Purpose                                                        | Contract types                          |
| --------------------------------- | -------------------------------------------------------------- | --------------------------------------- |
| `GET /health`                     | Liveness, no auth                                              | —                                       |
| `GET /ready`                      | Readiness (database ping)                                      | —                                       |
| `GET /jobs?status=&work_mode=&q=` | List jobs, filtered                                            | `Job[]`                                 |
| `POST /jobs/import`               | Fetch a posting preview by URL (rate-limited)                  | `JobImportRequest` → `JobImportPreview` |
| `POST /jobs`                      | Create a job; canonical-URL duplicates return the existing row | `JobCreate` → `{ job, duplicate }`      |
| `GET /jobs/:jobId`                | Job detail plus deterministic match                            | `JobDetailResponse`                     |
| `PATCH /jobs/:jobId`              | Update fields or status                                        | `JobUpdate` → `Job`                     |
| `DELETE /jobs/:jobId`             | Delete one of your jobs                                        | —                                       |
| `GET /profile/me`                 | Current profile                                                | `Profile`                               |
| `PUT /profile/me`                 | Update profile                                                 | `ProfileUpdate`                         |
| `POST /resumes`                   | Upload PDF resume (multipart `file`)                           | `ResumeUploadResponse`                  |
| `GET /resumes`                    | Signed URL for your resume (60 s)                              | `ResumeUploadResponse`                  |
| `DELETE /resumes`                 | Delete stored resume                                           | —                                       |

Mounts live in `apps/server/src/app.ts`: health at `/`, then `/jobs`,
`/profile`, `/resumes`.

## Job statuses

`JobStatus` in `packages/contracts/src/index.ts`:

```text
saved, applied, interview, offer, rejected, withdrawn
```

`WorkMode`: `remote | hybrid | onsite | unknown`.
`JobSourceType`: `manual | url_import`.

## Match result

`JobMatchResult`: `matched_skills[]`, `missing_skills[]`,
`role_match` (`matched | unmatched | unknown`),
`location_match` (`matched | unmatched | remote | unknown`), `evidence[]`.
Computed by `matchJobToProfile` in
`apps/server/src/modules/jobs/matcher.ts`. No numeric score exists.

## Contracts

`packages/contracts/src/index.ts` is the shared seam. Key exports:
`HttpUrl`, `JobStatus`, `WorkMode`, `JobSourceType`, `Profile`,
`ProfileUpdate`, `Job`, `JobCreate`, `JobUpdate`, `JobImportRequest`,
`JobImportPreview`, `JobMatchResult`, `JobDetailResponse`,
`RESUME_MAX_BYTES` (10485760), `RESUME_MIME` (`application/pdf`),
`RESUME_BUCKET` (`resumes`), `ResumeUploadResponse`, `ApiError`, `ok`.

Changing a contract shape changes web and server together.

## SQL functions and tables

Active tables: `public.users`, `public.user_profiles`, `public.jobs`,
`public.rate_limits`, plus Storage bucket `resumes`. Legacy task tables from
before the pivot remain in the database and unused by current code.

| Function               | Used by                                 |
| ---------------------- | --------------------------------------- |
| `consume_rate_limit`   | `POST /jobs/import` rate limiting       |
| `set_updated_at`       | `user_profiles.updated_at` trigger      |
| `jobs_set_updated_at`  | `jobs.updated_at` trigger (migration 8) |
| `handle_new_auth_user` | New-user profile bootstrap trigger      |

URL uniqueness: one row per `(user_id, source_url)` after canonicalization
(tracking parameters stripped, host lowercased, trailing slash normalized).

## Key dependencies

SvelteKit 3 / Svelte 5, Hono, Drizzle over `postgres.js`, Zod, Supabase
server/SSR packages. Playwright is a dev dependency for `e2e/` specs only.
The product ships no browser-automation, queue, or AI SDK dependency.
