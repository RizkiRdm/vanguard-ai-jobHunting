# Architecture

Why Vanguard is shaped the way it is. For exact endpoints and variables, read
[REFERENCE.md](REFERENCE.md). For the feature-by-feature map, read
[FEATURES.md](FEATURES.md).

## The pivot in one paragraph

Vanguard began as an AI agent that discovered jobs and filled application
forms in a browser. Live use showed the cost of that design: brittle page
automation, API spend on every step, and trust problems around automatic
submission. The workspace pivot (plan:
[pivot-plan-job-search-workspace-2026-12-24.md](pivot-plan-job-search-workspace-2026-12-24.md),
merged from `feat/workspace-pivot`) removed the AI SDKs, the browser agent,
the task worker, and the task queue. What remains is smaller: collect
postings, explain matches with fixed rules, and track status by hand.

## Processes

Two processes, kept separate:

```mermaid
flowchart LR
    U[Browser] --> W[SvelteKit web<br/>:5173]
    W -->|server code only<br/>bearer token from cookie| A[Hono API<br/>:8000]
    A --> DB[(Supabase Postgres)]
    A --> ST[(Private Storage<br/>resumes bucket)]
    A -->|public posting URL<br/>SSRF-guarded| EXT[Employer career page]
```

The browser never calls the API directly. SvelteKit server code holds the
session cookie and forwards requests. The API verifies the Supabase token
locally against the project JWKS on every route except health.

## Layers

Route handlers stay thin: validate, call a service or repository function,
format the envelope. SQL lives in repositories under
`apps/server/src/modules/<domain>/`. Shared Zod contracts live in
`packages/contracts` and change both apps at once. SQL migration files are
the schema. `apps/server/src/db/schema.ts` is a query-type mirror only;
`drizzle-kit push` is not used because RLS, triggers, and grants cannot be
expressed there.

## URL import

Paste a URL, review a preview, save.

1. `JobImportRequest` validates an `http`/`https` URL.
2. `url-policy.ts` resolves DNS and rejects private, loopback, and
   link-local addresses. Redirects are re-checked at each hop.
3. `job-import.ts` fetches with a timeout and a size cap, strips scripts and
   styles, and extracts Schema.org `JobPosting` JSON-LD first, then
   OpenGraph/meta fallbacks.
4. The dashboard shows a preview. Nothing saves without your review.
5. Saving canonicalizes the URL (tracking parameters removed, host
   lowercased, trailing slash normalized) and enforces one row per
   `(user_id, source_url)`.

Fetched content is untrusted. It renders as text, never as HTML, and it
cannot change server rules, because no model reads it.

## Matching

`matchJobToProfile` compares `Profile` fields with the saved job text:

- Skills: whole-term search over title plus description. Short skills such
  as `go` use non-alphanumeric boundaries so substrings do not count.
- Role: target-role tokens (length ≥ 3) searched in the job title.
- Location: remote jobs return `remote`; otherwise location tokens overlap
  between profile and job.

Every result carries `evidence` lines. The matcher invents no probability
and fills no missing qualification. Empty description or empty skills yield
explicit `unknown` evidence instead of a guess. Deterministic rules cost
nothing per job, behave the same on every run, and give users something
they can dispute by reading the posting.

## Security invariants

- Identity comes only from a verified token. User ids in bodies, queries,
  cookies, or client headers are ignored.
- The secret key bypasses RLS. Application code filters every user-owned
  query by the authenticated user id. RLS is a backstop.
- Resume uploads check size, MIME type, and `%PDF-` magic bytes, use a
  server-generated object name, and serve 60-second signed URLs.
- Imported pages pass SSRF policy before and during fetch.
- Missing environment variables abort startup. No fallback secrets.
- Logs go through the redacting `logger`. Tokens, cookies, and resume
  contents are never logged.

## Data

Postgres holds `users`, `user_profiles`, `jobs`, and `rate_limits`. Job
tracking columns arrived in migration `20260101000008_job_tracker.sql`.
Legacy task tables remain in hosted databases from before the pivot and
current code does not read them. Deleting them needs a migration and an
explicit request.

## What was removed, and what returning would take

Removed: AI model router and prompts, Playwright application/discovery
flows, the worker entry point, the Postgres task queue functions, and task
pages. Playwright remains only for end-to-end tests.

Any return of browser automation or AI features reopens the questions the
pivot settled: who approves submission, what stops spend, and what happens
when a page changes shape. Record answers in this file and in
[pivot-plan-job-search-workspace-2026-12-24.md](pivot-plan-job-search-workspace-2026-12-24.md)
before adding code.

## Limits today

- Import reads public, server-rendered pages. JavaScript-only postings and
  bot-blocked pages need manual entry.
- Matching reads profile fields only. It does not read your resume file.
- Status changes are manual. No calendar, email, or employer-site sync.
- Local MVP only. Hosting, billing, and pricing remain undecided.
