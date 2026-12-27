# Vanguard Pivot Plan — Deterministic Job Search Workspace

Date: 2026-12-24
Status: Implemented — merged to `main` from `feat/workspace-pivot` (2026-12-27); gate fixes followed. Kept as the decision record.
Source branch: `main` (`3c7e2d5`)
Proposed working branch: `feat/workspace-pivot`

## 1. Executive Summary

Vanguard is pivoting from an **AI Job Hunting Agent** (DuckDuckGo HTML scraping, Gemini AI extraction/decisions, Playwright browser form-filling, human-in-the-loop approval queue, and background worker leasing) to a **deterministic, AI-free, privacy-conscious Job Search Workspace**.

Positioning:

> A privacy-conscious, open-source job search workspace with transparent matching rules and a user-controlled application pipeline.

Core rule: Vanguard helps the user collect, evaluate, organize, and track job listings and applications. It does **not** use AI models, does **not** scrape general web search results, and does **not** auto-apply to jobs. Every match result is explainable from explicit rules and source data.

## 2. Repository Audit Snapshot (Current State)

Verified against `main` at `3c7e2d5`:

- **Open GitHub issues (3 open, 0 open PRs):**
  - `#109` — `[Discovery] Replace DuckDuckGo-first discovery with job provider adapters`
  - `#110` — `[Discovery] Implement candidate filtering, deduplication, relevance ranking, and target-count handling`
  - `#111` — `[Tasks] Support incremental job results and per-provider progress`
- **AI & browser automation surface:**
  - `apps/server/src/infrastructure/ai/`: `generate.ts`, `models.ts`, `prompts.ts` (+ 3 test files)
  - `apps/server/src/infrastructure/browser/`: `application.ts`, `discovery.ts`, `session.ts`, `url-policy.ts` (+ 4 test files)
  - `apps/server/src/worker.ts`, `apps/server/src/modules/tasks/worker.ts` (+ test)
  - `apps/server/src/modules/resumes/service.ts` calls `generateJson` for PDF profile extraction
  - Dependencies in `apps/server/package.json`: `@ai-sdk/anthropic`, `@ai-sdk/google`, `@ai-sdk/openai`, `ai`, `p-retry`, `playwright`
  - Env vars in `apps/server/src/config/env.ts`, `.env.example`, `.github/workflows/ci.yml`, `scripts/doctor.mjs`: `GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `AI_DECISION_MODEL`, `AI_EXTRACTION_MODEL`, `AI_DECISION_FALLBACK_MODEL`, `DAILY_TOKEN_BUDGET`, `WORKER_*`, `TASK_*`, `BROWSER_*`
- **Reusable assets to keep:**
  - `apps/server/src/infrastructure/browser/url-policy.ts` (strong SSRF IP/DNS policy — repurpose for plain HTTP URL import!)
  - `canonicalizeJobUrl` in `apps/server/src/modules/jobs/repository.ts` + unique index `jobs_user_canonical_url_idx` (`20260101000007_job_url_identity.sql`)
  - Private PDF resume upload, `%PDF-` magic-byte check, size/MIME limits, server-generated object names, 60s signed URLs (`modules/resumes/service.ts`)
  - Supabase Auth (`getUser()` in `apps/web/src/hooks.server.ts`, JWKS check in API), RLS policies (`USING` + `WITH CHECK` with `(select auth.uid())`)
  - Rate limiting (`rate_limits` / `consume_rate_limit`) — keep for HTTP URL import abuse protection
  - `@playwright/test` devDependency in root `package.json` (used for web E2E tests, unrelated to browser agent runtime)
- **Database migrations:**
  - `20260101000000` through `20260101000007` are applied to hosted Supabase. **Never edit historical migrations.** All schema changes must be new forward migrations.
- **UI drift against `docs/DESIGN.md`:**
  - `apps/web/src/app.css` imports Tailwind v4 + DaisyUI alongside custom design tokens, and three tokens drifted (`--steel: #94949e` vs `#71717a`, `--fog: #a1a1aa` vs `#858687`, `--ash: #b4b4bb` vs `#9d9e9f`).
  - `+page.svelte` uses forbidden gradients (`bg-gradient-to-b`), `shadow-2xl`/`shadow-lg`, traffic-light colored dots, `animate-pulse`, and bold headings.
  - `+layout.svelte`, `dashboard/+page.svelte`, `profile/+page.svelte`, `login/+page.svelte`, and `tasks/[id]/+page.svelte` mix DaisyUI classes (`alert`, `badge`, `card`, `input-bordered`, `divider`), `font-bold`/`font-semibold`, `rounded-2xl`, `shadow-sm`/`shadow-xl`, and ad-hoc Tailwind color fills (`bg-red-950/40`, `bg-emerald-950/40`, `bg-blue-950/40`) instead of `docs/DESIGN.md` classes (`.panel`, `.form-status`, `.btn-*`, weight 400 headlines, 0.5px hairlines, bone CTA `#f2f2f2` / `#333333`).
  - Note: both root `DESIGN.md` (reference style sheet) and `docs/DESIGN.md` (app UI system) exist. `docs/DESIGN.md` is the source of truth for `apps/web`.

## 3. Target Product Scope (MVP vs Later)

| Feature                  | Deterministic approach (no AI)                                            | Priority |
| ------------------------ | ------------------------------------------------------------------------- | -------- |
| Job inbox                | Add job via URL import or manual form                                     | MVP      |
| URL import               | HTTP fetch + SSRF guard + Schema.org `JobPosting` JSON-LD / meta fallback | MVP      |
| Job detail               | Company, title, location, work mode, salary, description, source URL      | MVP      |
| Application tracker      | Status: `saved`, `applied`, `interview`, `offer`, `rejected`, `withdrawn` | MVP      |
| Rule-based matching      | Transparent match breakdown (skills, keywords, location, seniority)       | MVP      |
| Duplicate detection      | Canonical URL normalization + `(user_id, source_url)` unique constraint   | MVP      |
| Private resume storage   | Upload, signed-URL view, delete PDF (no AI parsing)                       | MVP      |
| Notes & reminders        | Follow-up dates and interview notes per job                               | Next     |
| Resume versions          | Multiple PDF versions linked to specific job entries                      | Next     |
| Job board connectors     | Opt-in official APIs (e.g., Greenhouse Job Board, Lever Postings)         | Next     |
| Browser extension / clip | Save listings while browsing                                              | Later    |

Matching philosophy: never show invented percentages like "80% chance to get hired." Show concrete facts only (e.g. `2 of 3 profile skills found in description`, matched list, missing/unknown list, and source text provenance).

## 4. Target Architecture

### Recommended path (Staged — Option A)

Keep the existing monorepo boundaries (`apps/web`, `apps/server`, `packages/contracts`) during the AI-removal and UI pivot so diffs stay small and verifiable. Then decide in a separate milestone whether to collapse Hono into SvelteKit server routes/modules.

```mermaid
flowchart TD
    U["Browser / User"] --> W["SvelteKit (apps/web)"]
    W --> A["API / Business Logic (Hono -> later optional SvelteKit-only)"]
    A --> DB["Supabase Postgres + RLS"]
    A --> S["Supabase Storage (private PDFs)"]
    I["HTTP URL Import (SSRF-guarded)"] --> A
```

### Alternative path (Direct collapse — Option B)

Move Hono business logic and repositories directly into `apps/web/src/lib/server/` and remove `apps/server/` immediately. Higher risk and larger diff, but eliminates one process sooner.

**Non-negotiable guardrails (retained):**

- Identity comes only from verified Supabase Auth tokens; every query filters on authenticated `user_id` (RLS is defense-in-depth).
- No `{@html}` for imported job descriptions or user-supplied text.
- URL import enforces scheme (`http`/`https`), DNS resolution, private/loopback/link-local IP blocking, redirect hop limit with per-hop SSRF re-check, timeout, byte size cap, and content-type check.
- No Redis, second ORM, second UI framework, or fabricated job/match data.
- Keep `bun run check` green before every commit.

## 5. Execution Phases (Ordered)

### Phase 1 — Create Pivot Branch

1. Ensure `main` is clean and up to date with `origin/main`.
2. Create and switch to `feat/workspace-pivot` (never commit pivot work directly to `main`).
3. Verify baseline `bun run check` status before edits.

### Phase 2 — Remove / Replace AI & Auto-Apply Features

Goal: eliminate all AI SDK calls, browser-agent runtime code, AI env vars, and dead worker entry points while keeping auth, profile, private PDF resume storage, and jobs working.

**Delete:**

- `apps/server/src/infrastructure/ai/generate.ts` (+ `.test.ts`)
- `apps/server/src/infrastructure/ai/models.ts` (+ `.test.ts`)
- `apps/server/src/infrastructure/ai/prompts.ts` (+ `.test.ts`)
- `apps/server/src/infrastructure/browser/application.ts` (+ `.test.ts`)
- `apps/server/src/infrastructure/browser/discovery.ts` (+ `.test.ts`)
- `apps/server/src/infrastructure/browser/session.ts` (+ `.test.ts`)
- `apps/server/src/worker.ts`
- `apps/server/src/modules/tasks/worker.ts` (+ `.test.ts`)
- `apps/server/src/infrastructure/queue.ts` (once task worker is removed and no callers remain)

**Move / Refactor:**

- Move `apps/server/src/infrastructure/browser/url-policy.ts` (+ `.test.ts`) → `apps/server/src/infrastructure/http/url-policy.ts`. Remove Playwright `Request`/`Route` imports and replace with a pure HTTP SSRF guard (`assertAllowedUrl` + guarded fetch helper with redirect re-checks, timeout, and size cap).

**Modify:**

- `apps/server/src/modules/resumes/service.ts`: remove `generateJson`, `RESUME_PARSE_SYSTEM_PROMPT`, `mergeProfile` extraction block, and `extractedProfile` return field. Keep PDF magic-byte, size, MIME, upload, cleanup, signed URL, and delete logic.
- `packages/contracts/src/index.ts` (+ `.test.ts`): remove `extractedProfile` from `ResumeUploadResponse`. Introduce workspace schemas (`JobStatus`, `WorkMode`, `JobCreate`, `JobUpdate`, `JobImportRequest`, `JobMatchResult`). Deprecate/remove `Task*`, `DiscoverRequest`, `ApplyRequest`, `HitlAnswer`, `Approval*` in lockstep with route/UI removal.
- `apps/server/src/config/env.ts` (+ `.test.ts`): remove `PROVIDER_API_KEYS`, `AI_MODEL_ROLES`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `AI_DECISION_MODEL`, `AI_EXTRACTION_MODEL`, `AI_DECISION_FALLBACK_MODEL`, `DAILY_TOKEN_BUDGET`, `WORKER_*`, `TASK_*`, `BROWSER_*`. Keep DB, Supabase, HTTP/CORS, and `RATE_LIMIT_*`.
- `apps/server/src/app.ts` & `apps/server/src/modules/tasks/*`: remove `POST /tasks/discover`, `POST /tasks/apply`, and agent approval endpoints when replaced by `/jobs` CRUD/import endpoints (so no dead endpoints linger).
- `apps/server/package.json`: remove `@ai-sdk/anthropic`, `@ai-sdk/google`, `@ai-sdk/openai`, `ai`, `p-retry`, `playwright`.
- Root `package.json`: remove `worker` script; update `description` ("Vanguard job search workspace"). **Keep `@playwright/test`** for web E2E testing.
- `.env.example`, `.github/workflows/ci.yml`: remove `GEMINI_API_KEY` and all AI/worker/browser-agent vars. Keep Playwright browser install in CI solely for `bun run test:e2e`.
- `Dockerfile` & `docker-compose.yml`: remove runtime Playwright/Chromium install (`PLAYWRIGHT_BROWSERS_PATH`) and `worker` / `browser-state` service.
- `scripts/doctor.mjs` (+ `scripts/doctor.test.mjs`): remove `aiConfigStatus` and worker/browser checks.
- `apps/web/src/routes/profile/+page.server.ts` & `+page.svelte`: remove `extractedProfile` / `parsing` phase and AI autofill copy.

**Database cleanup note:**

- Do **not** drop `tasks`, `llm_usage_log`, or `budget_counters` blindly in Phase 2. First leave them unreferenced, add the new forward migration for job tracking columns/tables, and only create a drop migration after explicit owner confirmation (destructive data decision).

### Phase 3 — Close All Open GitHub Issues

After branch creation and owner sign-off on this plan:

1. Close `#109`, `#110`, and `#111` via `gh issue close --reason "not planned"` with a short comment linking the pivot direction and `docs/pivot-plan-job-search-workspace-2026-12-24.md`.
2. Verify `gh issue list -R RizkiRdm/vanguard-ai-jobHunting --state open` returns `[]`.
3. Optionally create fresh MVP issues for the new workspace direction only if requested.

### Phase 4 — Update `PRODUCT.md` and Core Docs

1. Rewrite `PRODUCT.md` (preserving `<!-- impeccable:product-schema 1 -->`):
   - **Users**: job seekers managing an active search who want structured tracking and explainable skill matching without handing control or credentials to an AI auto-apply bot.
   - **Product Purpose**: collect real listings (URL import or manual), inspect transparent rule-based match breakdowns against profile data, and manage application status end-to-end.
   - **Positioning**: privacy-conscious, open-source job search workspace; deterministic matching; zero AI; zero auto-apply; honest empty states.
   - **Operating Context**: SvelteKit UI + server API + Supabase Auth/Postgres/Storage (private PDF bucket). No worker, no browser automation, no LLM token budget.
   - **Capabilities & Constraints**: Schema.org `JobPosting` import with SSRF guard, manual entry fallback, canonical URL deduplication, least-privilege auth + RLS, untrusted external page content treated strictly as data.
   - **Product Principles**: (1) User-controlled pipeline, (2) Transparent deterministic matching, (3) Honest data, (4) Least privilege, (5) Untrusted external content.
2. Sync related documentation in the same or follow-up PR:
   - `README.md`, `AGENTS.md`, `docs/FEATURES.md`, `docs/ARCHITECTURE.md`, `docs/SETUP.md`, `docs/REFERENCE.md`, `CHANGELOG.md`.

### Phase 5 — UI Overhaul Across All Pages (Following `docs/DESIGN.md`)

#### 5.1 Design System Alignment

- Reconcile token drift between `docs/DESIGN.md` and `apps/web/src/app.css` (decide whether to keep higher-contrast `--steel`/`--fog`/`--ash` in `app.css` and update `docs/DESIGN.md`, or revert to exact hexes).
- Standardize on `app.css` component classes (`.panel`, `.panel-header`, `.panel-title`, `.panel-description`, `.btn`, `.btn-primary`, `.btn-secondary`, `.btn-quiet`, `.btn-danger`, `.btn-small`, `.form-status`, `.empty-state`, `.listing-card`, `.auth-wrap`, `.auth-card`, `.auth-switch`, `.json-details`).
- Eliminate forbidden patterns across all routes:
  - No gradients (`bg-gradient-*`), glows, or heavy shadows (`shadow-lg`, `shadow-xl`, `shadow-2xl`, `shadow-sm`). Only `--shadow-card`.
  - No weight 600/700 headlines — use weight `400` (`480` max on `h3`/UI labels).
  - No blue CTA fills — primary CTA is `--bone` (`#f2f2f2`) with `--ink` (`#333333`).
  - No decorative amber or ad-hoc `bg-red-950/40`, `bg-emerald-950/40`, `bg-blue-950/40`.
  - No `rounded-2xl` on generic cards/panels — stick to `10px` controls, `12px` panels, `16px` auth card, `--radius-pill` pills.
  - Keep mobile-first 320px survivability, two-column breakpoints starting cleanly, visible labels tied via `for`/`id`, `role="alert"` / `role="status"`, `prefers-reduced-motion`, no `{@html}`.
- Extend `StatusBadge.svelte` (and `docs/DESIGN.md`) with semantic application pipeline statuses: `saved`, `applied`, `interview`, `offer`, `rejected`, `withdrawn`.
- Evaluate removing DaisyUI (`@plugin "daisyui"`) from `apps/web/src/app.css` and `apps/web/package.json` once DaisyUI classes are gone.

#### 5.2 Page-by-Page Redesign

1. **`apps/web/src/routes/+layout.svelte`**
   - Update `<meta name="description">` and `.brand-note` to Job Search Workspace copy (no "Autonomous job discovery & application drafting").
   - Use `.app-header`, `.header-inner`, `.brand`, `.brand-mark`, `.brand-name`, `.app-nav`, `.nav-link` strictly from `app.css` (remove conflicting Tailwind/bold overrides).
   - Add `aria-current="page"` for active route (`/dashboard`, `/profile`).
   - Hide app navigation on `/login` per `docs/DESIGN.md` (or confirm clean minimal header).
   - Preserve `document.documentElement.dataset.hydrated = 'true'` for E2E.
2. **`apps/web/src/routes/+page.svelte` (Landing Page, `csr = false`)**
   - Remove AI/Gemini/Playwright hero copy, pulsing dot, traffic-light terminal window, amber `WAITING_FOR_USER` badge, and gradient safety banner.
   - Rebuild with calm matte-black control-room aesthetic: weight-400 `h1` headline, `.lead` copy, bone primary CTA (`Get started`), quiet/secondary CTA (`Sign in`).
   - Static illustrative workspace preview (flat `.panel`, hairline divider, sample pipeline row + transparent rule match breakdown — labeled as illustrative, never fake metrics).
   - 4-step deterministic workflow: `01 / COLLECT`, `02 / MATCH`, `03 / REVIEW`, `04 / TRACK`.
   - Architecture/trust cards: Privacy-first storage, Transparent matching rules, User-controlled pipeline (zero AI, zero auto-apply).
3. **`apps/web/src/routes/login/+page.svelte`**
   - Convert to clean `.auth-wrap` > `.auth-card`, `.auth-switch` (`aria-pressed`), `.form-status` for errors/info, standard labeled inputs, `.btn-primary` / `.btn-secondary`.
   - Remove DaisyUI `card`, `divider`, `input-bordered`, `alert-*`, `shadow-xl`.
   - Update footnote/meta copy to reflect Job Search Workspace.
4. **`apps/web/src/routes/dashboard/+page.svelte` (Job Inbox & Tracker)**
   - Replace task queue, HITL waiting banner, "Find jobs" discovery form, and "Apply to a job URL" form.
   - Layout (`.dashboard-layout`, two-column above 620px):
     - **Primary column**: Filter bar (status filter, search keyword, work mode/location) + `.listing-card` pipeline list showing title, company, location, salary (only when present), `StatusBadge`, deterministic match summary (`e.g. 2/3 skills matched`), and quick status update or open link. Honest `.empty-state` when empty.
     - **Side column**: "Add job" panel with two clean modes/forms: **Import from URL** (calls server HTTP importer with SSRF guard → pre-fills reviewable fields; falls back cleanly to manual on failure) and **Add manually**.
5. **`apps/web/src/routes/jobs/[id]/+page.svelte` (replaces `tasks/[id]`)**
   - Header with title, company, location, work mode, salary (if present), external link (`rel="noreferrer noopener"`, `target="_blank"`), and `StatusBadge`.
   - **Status panel**: transition between `saved`, `applied`, `interview`, `offer`, `rejected`, `withdrawn`.
   - **Rule-based match breakdown panel**: explicit list of matched skills, unmatched/unknown skills, role/location keyword checks, and plain-language rule explanation (never a fake hire probability).
   - **Edit / Delete job** controls (`.btn-secondary`, `.btn-danger` with confirmation).
   - **Job description** rendered strictly as plain text (no `{@html}`), with raw imported metadata inside `<details class="json-details">`.
   - Remove `apps/web/src/routes/tasks/[id]/*` once redirected/replaced.
6. **`apps/web/src/routes/profile/+page.svelte`**
   - Rebuild using `.panel`, `.panel-header`, `.panel-title`, `.panel-description`, standard inputs, and `.form-status`.
   - Remove AI auto-fill messaging, `parsing` state, `extractedProfile` banner, and browser-agent wording.
   - Explain clearly that `skills`, `target_role`, `location`, and `experience_years` drive **deterministic matching rules**.
   - Keep PDF resume upload, short-lived signed URL view, and delete actions.
7. **`apps/web/src/routes/+error.svelte`**
   - Audit and align with `docs/DESIGN.md` tokens/classes.

### Phase 6 — Deterministic Backend & Data Model (MVP)

1. **Forward SQL migration** (`supabase/migrations/<timestamp>_job_tracker.sql`):
   - Evolve `public.jobs` (or introduce `public.job_entries` — confirm in decisions below): add `status` (`CHECK` in `saved|applied|interview|offer|rejected|withdrawn`, default `saved`), `work_mode` (`remote|hybrid|onsite|unknown`), `seniority`, `salary_text`, `source_type` (`manual|url_import`), `raw_metadata` (`jsonb`), `notes`, `applied_at`, `updated_at` (+ `set_updated_at` trigger). Keep RLS policy `(select auth.uid()) = user_id` for both `USING` and `WITH CHECK`.
   - Mirror changes in `apps/server/src/db/schema.ts`.
   - Later optional migration for `job_activities`, `reminders`, `resume_versions`.
2. **HTTP URL importer** (`apps/server/src/infrastructure/http/job-import.ts` + tests):
   - Reuse hardened SSRF guard from `url-policy.ts`.
   - Enforce timeout (e.g. 8s), max redirect hops (e.g. 3 with SSRF check per hop), max body size (e.g. 1 MB), HTML content-type check.
   - Extract Schema.org `JobPosting` JSON-LD first; fallback to `<title>` / OpenGraph meta tags; return partial editable fields so user always verifies before saving.
3. **Deterministic matcher** (`packages/contracts` or `apps/server/src/modules/jobs/matcher.ts` + tests):
   - Pure function comparing `Profile` vs `Job`: normalized token matching for skills, target role keyword check, location/remote check, experience/seniority keyword detection.
   - Outputs `{ matchedSkills, missingSkills, roleMatches, locationMatch, sourceEvidence }` — transparent and 100% unit-testable.
4. **API endpoints** (`apps/server/src/modules/jobs/routes.ts`):
   - `GET /jobs` (with optional `status`, `q`, `work_mode`, `location` filters)
   - `GET /jobs/:id`
   - `POST /jobs` (manual create, idempotent via `canonicalizeJobUrl`)
   - `PATCH /jobs/:id` (edit fields, status transition, notes)
   - `DELETE /jobs/:id`
   - `POST /jobs/import` (rate-limited, SSRF-guarded preview extraction — does not silently save unreviewed data)
5. **E2E tests** (`e2e/`):
   - Update `landing.spec.ts` (new hero copy & login CTA).
   - Update `auth-guard.spec.ts` (`/dashboard`, `/jobs/<uuid>`).
   - Keep `login.spec.ts` and `health.spec.ts` passing (adjust if Hono is later removed).
   - Add UI assertions for mobile 320px overflow and core job workspace flows where feasible.

### Phase 7 — Verification & Release Hygiene

- Run `bun run check` (`typecheck` → `lint` → `format:check` → `test` → `build`).
- Run `bun run doctor`.
- Run `bun run test:e2e`.
- Security checklist:
  - Cross-user read/write isolation verified on every new job endpoint (filters on `user_id`).
  - SSRF unit tests cover `localhost`, `127.0.0.1`, `169.254.169.254`, private RFC1918/IPv6 ranges, DNS resolution failure, redirect to private IP, timeout, and oversized responses.
  - Zero `{@html}` on imported/user strings.
  - Zero AI/secret keys required to build or run.
- Run `graphify update .` after code changes (if `graphify` CLI is available).
- Commit selectively per phase using Conventional Commits, push `feat/workspace-pivot`, and open a PR to `main`.

## 6. Open Decisions Needed Before Execution

1. **Branch name**: confirm `feat/workspace-pivot` (or specify another name).
2. **Backend structure**:
   - **Option A (recommended)**: keep thin Hono API during AI removal + UI pivot; consolidate into SvelteKit-only in a follow-up step.
   - **Option B**: collapse Hono into SvelteKit server routes right away.
3. **Database table strategy**:
   - **Extend `public.jobs`** with tracker columns vs **create new `public.job_entries`** table.
   - **Keep legacy `tasks` / `llm_usage_log` / `budget_counters` dormant** for now vs **drop them in a forward migration** (requires explicit approval because it deletes data).
4. **Design token alignment & DaisyUI**:
   - Keep the slightly brighter `app.css` tokens (`--steel: #94949e`, `--fog: #a1a1aa`, `--ash: #b4b4bb`) for better contrast and update `docs/DESIGN.md`, **or** revert `app.css` to the exact hex values currently in `docs/DESIGN.md`.
   - Remove DaisyUI (`@plugin "daisyui"`) and rely solely on `app.css` classes (+ optional minimal Tailwind layout utilities)?
