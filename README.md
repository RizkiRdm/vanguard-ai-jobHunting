# Vanguard

A privacy-conscious, open-source job search workspace with transparent matching rules
and a user-controlled application pipeline.

Vanguard helps you collect real job listings (via SSRF-guarded URL import or manual
entry), compare them against your profile using deterministic rules, and track every
application from `saved` to `offer`. It uses **no AI** and **no auto-apply**.

## What it does

- **Job inbox & URL import** — paste a job posting URL to extract Schema.org
  `JobPosting` JSON-LD or HTML metadata through an SSRF-guarded HTTP fetcher, review
  the fields, and save—or enter details manually.
- **Duplicate detection** — canonicalizes job URLs (stripping tracking parameters
  and normalizing hosts/paths) and enforces one entry per `(user_id, source_url)`.
- **Transparent rule-based matching** — compares your profile skills, target role,
  and location against the job description and shows exact matched/missing items
  without invented probabilities.
- **Application tracker** — moves each job across `saved`, `applied`, `interview`,
  `offer`, `rejected`, and `withdrawn` with notes and timestamps.
- **Private resume storage** — validates PDFs by size, MIME type, and `%PDF-` magic
  bytes, stores them in a private Supabase bucket, and serves 60s signed URLs.

## Stack

| Layer    | Choice                                                         |
| -------- | -------------------------------------------------------------- |
| Web      | SvelteKit 3, Svelte 5, TypeScript strict                       |
| API      | Hono on Node.js 22                                             |
| Database | Supabase Postgres, Drizzle as the query layer, SQL migrations  |
| Auth     | Supabase Auth; server verifies tokens against the project JWKS |
| Files    | Supabase Storage, private bucket, signed URLs only             |

The web app never calls the API from the browser: SvelteKit server code holds the
session cookie and forwards requests with the user's bearer token.

## Five minute path

```bash
bun install
cp .env.example .env      # fill in Supabase and the pooler URL
bun run db:migrate        # applies supabase/migrations/*.sql in order
```

Then, in two terminals:

```bash
bun run dev:web           # http://localhost:5173
bun run dev:server        # http://localhost:8000
```

Create an account on the login page, fill in your profile and skills, optionally
upload a PDF resume, then import or add your first job from the dashboard.

## Checks

```bash
bun run check             # typecheck + lint + format:check + test + build, same as CI
bun run doctor            # node, deps, lockfile, env names, migrations
bun run test:e2e          # Playwright web E2E specs
```

## Layout

```
apps/web/                SvelteKit UI (routes, server actions, session cookie)
apps/server/src/         Hono API, modules, HTTP SSRF/import infrastructure
packages/contracts/      Zod schemas and types shared by web and server
supabase/migrations/     schema, SQL functions, RLS policies, storage bucket
supabase/local-stub.sql  auth/storage stubs so migrations run on plain Postgres
docs/                    pivot plan, design system, feature map, setup
```

## Security model

- Identity comes only from a verified Supabase access token checked against the
  project JWKS. A user id in a body, query string or header is never trusted.
- Every user-owned query filters on the authenticated user id; the secret key
  bypasses RLS, so RLS is a backstop, not authorization.
- URL imports validate `http`/`https` schemes, resolve DNS to reject private,
  loopback, and link-local IPs, re-check redirects, and cap response size and time.
- Resumes are validated by size, MIME type and `%PDF-` magic bytes, stored under a
  server-generated name in a private bucket, and served through 60 second signed
  URLs.
- Imported page content and job descriptions are untrusted data and rendered as
  plain text (never `{@html}`).
- No hardcoded or fallback secrets; a missing variable aborts startup.
