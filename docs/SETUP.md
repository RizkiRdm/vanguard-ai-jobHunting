# Setup

How to run Vanguard locally: web app plus API, backed by Supabase Postgres
and Storage. There is no worker process in the current product.

## 1. Prerequisites

- Node.js 22 or later, Bun
- A Supabase project with Postgres and Storage
- A job posting URL for the first-run check in [TUTORIAL.md](TUTORIAL.md)

## 2. Environment

```bash
cp .env.example .env
```

Fill every value. Missing values stop startup by design.

| Variable                    | Where to get it                                              |
| --------------------------- | ------------------------------------------------------------ |
| `DATABASE_URL`              | Supabase pooler URL on port `6543` (transaction mode)        |
| `SUPABASE_URL`              | Dashboard → Project Settings → API                           |
| `SUPABASE_PUBLISHABLE_KEY`  | Dashboard → Project Settings → API                           |
| `SUPABASE_SECRET_KEY`       | Dashboard → Project Settings → API (server only, never ship) |
| `SUPABASE_JWKS_URL`         | `SUPABASE_URL/auth/v1/.well-known/jwks.json`                 |
| `API_BASE_URL`              | Web app → API, usually `http://localhost:8000`               |
| `WEB_ORIGIN`                | Allowed CORS origin, usually `http://localhost:5173`         |
| `API_PORT`                  | API port, default `8000`                                     |
| `RATE_LIMIT_MAX`            | Import requests per window, default `30`                     |
| `RATE_LIMIT_WINDOW_SECONDS` | Rate-limit window, default `60`                              |

Web-only public values (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`) are
re-validated by `apps/web/src/env.ts`. The pooler port `6543` does not support
prepared statements. The server client sets `prepare: false`. Keep that.

## 3. Database

```bash
bun install
bun run db:migrate
```

`db:migrate` applies `supabase/migrations/*.sql` in name order and records
each file in `public.schema_migrations`. Migration
`20260101000008_job_tracker.sql` adds the workspace tracker columns to
`jobs`: `status`, `work_mode`, `salary_text`, `source_type`, `raw_metadata`,
`notes`, `applied_at`, and `updated_at`.

Never edit a migration that has run against a database. Add a new file.

## 4. Supabase Auth

Enable email sign-in for the MVP. Google OAuth setup is a recipe in
[HOW_TO_GUIDES.md](HOW_TO_GUIDES.md#1-configure-google-sign-in).

The API verifies access tokens locally against `SUPABASE_JWKS_URL`. Identity
comes from the verified token only.

## 5. Run it

Two terminals:

```bash
bun run dev:web       # http://localhost:5173
bun run dev:server    # http://localhost:8000
```

Landing page: `/`. Signed-in workspace: `/dashboard`.

## 6. Verify the setup

```bash
bun run doctor        # toolchain, env names, lockfile, migrations
bun run check         # typecheck, lint, format, tests, build
bun run test:e2e      # browser specs for landing, login, guard, health
```

`doctor` prints variable names, never values. A skipped database test is not
a pass. Point `TEST_DATABASE_URL` at a Postgres with
`supabase/local-stub.sql` applied when you need integration coverage.

## 7. Common problems

| Symptom                      | Check                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------ |
| Web build fails on env       | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `API_BASE_URL` must exist at build/start             |
| API exits at startup         | A required variable in section 2 is missing or malformed                                         |
| Dashboard redirects to login | Sign in; the session guard sends signed-out visitors to `/login`                                 |
| URL import fails             | The page may block fetchers, be JavaScript-rendered, or fail SSRF checks. Enter details manually |
| Duplicate job appears        | Confirm both entries share one canonical URL per `(user_id, source_url)`                         |
| Prepared-statement errors    | Use the `6543` pooler URL and keep `prepare: false` in `getDb()`                                 |

## 8. Deployment notes

Nothing is deployed today. A deployment needs the same environment
variables, migrations applied in order, and `API_BASE_URL` / `WEB_ORIGIN`
pointed at the real hosts. Do not add billing, a queue, or a second frontend
without an explicit product decision. See [ARCHITECTURE.md](ARCHITECTURE.md).
