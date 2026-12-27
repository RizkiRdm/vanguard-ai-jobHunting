---
title: 'Vanguard audit remediation — agent and subagent execution plan'
type: plan
date: 2026-12-20
timestamp: 2026-12-20T15:08:39Z
status: superseded 2026-12-28 by the workspace pivot (see ARCHITECTURE.md)
---

# Vanguard audit remediation — agent and subagent execution plan

**Timestamp:** 2026-12-20T15:08:39Z  
**Status:** Plan only. No production code changed. No issues closed.  
**Repo copy:** `docs/audit-remediation-plan-2026-12-20.md`

## Goal Capsule

- **Objective:** Remove the verified security, correctness, and test-coverage risks from the audit, starting with unapproved/duplicate browser submissions, while preserving the existing stack and contracts.
- **Means:** Small vertical workstreams. Each fix gets a failing test first, a minimal implementation, a review, and the full verification gate.
- **Execution profile:** P0 strictly sequential. P1 runs after P0, with non-overlapping file ownership. P2 last. Separate feature work (#109/#110/#111) is not part of this remediation plan.
- **Who finishes:** Main AGENT orchestrates and approves scope; TestEngineer writes/updates tests and verifies; CoderAgent implements one workstream at a time; CodeReviewer signs off; DocWriter updates docs.
- **Stop conditions:** Stop and ask the user if a fix changes the data model, public API contract, approval flow semantics beyond the listed fix, or requires deleting untracked user files. Never weaken a test to make CI green. Never close an incomplete issue.

## Audit baseline (measured 2026-12-20)

| Signal                           | Result                                                      | Gap / note                                                                         |
| -------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `bun run check`                  | PASS — 197 passed, 7 skipped tests                          | Includes typecheck, lint, format, test, build                                      |
| `bun run test:e2e`               | PASS — 6/6 specs                                            | Only public/auth-guard flows; no authenticated flows                               |
| `bun run doctor`                 | PASS — 0 errors, 1 warning                                  | `TEST_DATABASE_URL` missing; warning says 4 DB tests, actual skipped = 7           |
| `agent-browser` live             | PASS — `/`, `/login`, `/dashboard` guard, inline validation | No page errors; no authenticated task/profile run                                  |
| DB/worker/live discovery         | Not fully exercised                                         | 7 SQL integration tests skipped; worker mocks providers; no live DuckDuckGo/AI run |
| Lighthouse / CrUX / rendered DOM | Not measured                                                | No deployed URL provided                                                           |

## Root-cause workstreams

Each item lists the files to inspect, the required change, and the completion criterion. Main AGENT owns final scope; TestEngineer and CodeReviewer do not edit production code.

### P0 — Must fix first (sequential)

#### P0-1 — Close approval gate bypass

- **Evidence:** `apps/server/src/infrastructure/browser/application.ts:78,120-128`; test codifies hole at `application.test.ts:156-166`.
- **Root cause:** Gate checks only string equality with `ctx.submitSelector`. With no captured selector, or a different selector string, an AI-chosen click on the real submit control still passes.
- **Owner:** TestEngineer (red test) → CoderAgent (fix) → CodeReviewer.
- **CoderAgent must:**
  - Replace the single string-equality check with a submit-intent check: without a persisted approval, a click on a submit-like control or form-submit target must never execute; it must park/fail awaiting approval as the existing flow expects.
  - Allow submission only when `approvalGranted` is true and the approved selector matches the submitted control.
  - Keep the approval record merge/resume behavior intact; do not redesign task states.
- **TestEngineer must:**
  - Replace the test that allows a different selector with deterministic tests for: no selector, different selector, submit-like target, and approved exact selector.
  - Add an assertion that no `page.click` occurs for blocked submissions.
- **Done when:** New tests fail before the fix and pass after; `bun run check` and `bun run test:e2e` pass; a review confirms no generic click can submit without approval.

#### P0-2 — Enforce lease/cancel ownership inside browser loop

- **Evidence:** `apps/server/src/modules/tasks/worker.ts:299-345`, `infrastructure/browser/application.ts:80-189`; cancel/lease SQL is in `supabase/migrations/20260101000001_task_queue.sql:274`.
- **Root cause:** Ownership is asserted only before database writes. A cancelled task or a reclaimed lease remains controllable by the old browser loop.
- **Owner:** TestEngineer → CoderAgent → CodeReviewer.
- **CoderAgent must:**
  - Pass an ownership/cancellation checker from the worker into `runApplication`.
  - Check before each browser side effect (click, fill, select, upload, submit attempt); stop immediately on cancellation or lost lease without submitting.
  - Preserve existing error/finish/retry transitions through SQL functions.
- **TestEngineer must:**
  - Add a worker/application regression test where cancellation or lease loss occurs mid-loop; assert no later action executes and no submission happens.
- **Done when:** Mid-loop cancellation/lease-loss test passes; no worker writes terminal state without ownership; full check/e2e gate passes.

#### P0-3 — Distinguish blocked discovery from genuine zero results

- **Evidence:** `apps/server/src/infrastructure/browser/discovery.ts:136`; `modules/tasks/worker.ts:65-81`; `discovery.test.ts:207`; UI mapping in `apps/web/src/routes/tasks/[id]/task-result.ts:15-32`.
- **Root cause:** Any page with zero extracted results returns `[]`; the worker reports `succeeded, found: 0`. CAPTCHA/consent/markup-change pages become false successes.
- **Owner:** TestEngineer → CoderAgent → CodeReviewer.
- **CoderAgent must:**
  - Distinguish: no results container / blocked page vs results container present but empty.
  - Propagate a typed blocked/failed outcome so the worker fails/retries or reports honestly using existing task states; do not fabricate a new state unless approved.
  - Keep honest empty UI for genuine zero.
- **TestEngineer must:**
  - Update the test that currently codifies zero-as-empty; add blocked-vs-empty fixtures and assert worker outcome.
- **Done when:** Blocked page does not finish `succeeded, found:0`; genuine empty remains successful zero; tests and full gate pass.

#### P0-4 — Align dedupe counts with task-linked jobs

- **Evidence:** `apps/server/src/modules/jobs/repository.ts:59-96,108-115`; `worker.ts:67-81`.
- **Root cause:** Duplicate insert returns the old row; the worker counts it in `found/job_ids` but the old row retains the old `task_id`, while task detail filters by the current `task_id`.
- **Owner:** TestEngineer → CoderAgent → CodeReviewer.
- **CoderAgent must:**
  - Return whether the insert created a row vs returned an existing row.
  - Count and link only newly inserted jobs for the current task, or otherwise make task counts and task list agree; prefer the smallest change that keeps old jobs intact.
- **TestEngineer must:**
  - Add a repeat-search/dedupe test asserting `found` equals the rows returned for the task and no duplicate is created.
- **Done when:** Repeat search summary and task detail list agree; existing dedupe integration coverage remains green.

### P1 — Should fix (after P0; parallelize only with disjoint files)

| ID   | Fix                                              | Files / evidence                                                                  | Owner and done criterion                                                                                                                                                                                                                                                                                  |
| ---- | ------------------------------------------------ | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1-1 | Run e2e in CI with Chromium provisioned          | `.github/workflows/ci.yml`, `package.json:25`, `playwright.config.ts`             | TestEngineer defines job; CoderAgent edits workflow. CI no longer skips e2e implicitly; browser install is explicit.                                                                                                                                                                                      |
| P1-2 | Stop 3s polling on `waiting_for_user`            | `apps/web/src/routes/tasks/[id]/+page.svelte:12-22`                               | CoderAgent polls only `queued`/`running`; add/adjust UI test if available; document manual refresh expectation.                                                                                                                                                                                           |
| P1-3 | Replace sequential job inserts with batch insert | `worker.ts:67-79`                                                                 | CoderAgent uses one bulk insert with conflict handling and retains retry behavior; test duplicate + batch paths.                                                                                                                                                                                          |
| P1-4 | Bound task job list                              | `jobs/repository.ts:108-114`                                                      | CoderAgent adds deterministic ordering + `.limit(100)` consistent with siblings; test ordering/limit.                                                                                                                                                                                                     |
| P1-5 | Fix canonical URL scheme/query order edge cases  | `jobs/repository.ts:46-57`, migration `20260101000007`                            | CoderAgent preserves safe scheme where appropriate and sorts query params without merging distinct jobs; add canonicalization tests and decide whether existing rows need a migration.                                                                                                                    |
| P1-6 | Add baseline security headers                    | `apps/web/src/hooks.server.ts:50`, `apps/server/src/app.ts`                       | CoderAgent adds safe headers (`X-Content-Type-Options`, frame restriction; HSTS only if TLS/proxy expectation is confirmed). Start CSP report-only or minimal to avoid breaking Svelte inline output. Verify browser/e2e.                                                                                 |
| P1-7 | Make profile merge clear/semantics explicit      | `profile/repository.ts:82-86`                                                     | CoderAgent chooses explicit merge-vs-replace behavior with `??`/documented semantics, adds test for missing phone on resume re-upload. Ask if product semantics unclear.                                                                                                                                  |
| P1-8 | Rate-limit resume upload                         | `resumes/routes.ts:13-20`                                                         | CoderAgent reuses existing `rateLimit` mechanism with a resumes scope; test limit behavior.                                                                                                                                                                                                               |
| P1-9 | Run DB/worker integration failure paths in CI    | `repository.integration.test.ts:27-28`, worker/discovery tests, CI Postgres setup | TestEngineer maps uncovered #119 behaviors (approval, lease, cancellation, blocked vs zero, partial/provider errors) to deterministic tests; CI runs all DB integration tests with `TEST_DATABASE_URL`; live-provider tests stay opt-in/documented. Doctor message corrected from 4 to actual test count. |

### P2 — Nice to have (only after P0/P1)

1. Inspect untracked files before changing: commit `packages/contracts/src/index.test.ts` if valid and within scope; inspect `.github/hooks/` before deleting; remove or gitignore root screenshots `login-*.png`, `profile-*.png`.
2. Remove dead dependency/parameter after grep proving no imports/callers: `drizzle-kit`, `openSession(_userId)`.
3. Remove duplicate page/layout `<title>`; consider canonical/OG/sitemap only for the single public route; enlarge password visibility toggle to `min-h-11 min-w-11`.
4. Fix `docs/FEATURES.md` Anime.js drift and stale doctor message.

## What AGENTS and SUBAGENTS must do

### Main AGENT (orchestrator)

- Read `AGENTS.md`, `docs/FEATURES.md` relevant row, and target module before touching code.
- Keep this plan as the scope gate; do not implement P2 or feature work early.
- Launch read-only exploration first; then assign one writer per file area.
- Ensure every P0/P1 behavior change has a test that fails before the fix.
- Run the verification gate before any commit; stage files selectively; use conventional commit messages; never force-push `main`; never commit secrets.
- Run `graphify update .` after code changes.
- Do not close GitHub issues until every acceptance criterion is verified in code and tests. Report unverified items explicitly.

### TestEngineer subagent

- Convert each workstream into deterministic regression tests; replace tests that codify known bugs, do not just delete them.
- Run `bun run check`, `bun run test:e2e`, DB integration with disposable Postgres + `supabase/local-stub.sql`, `bun run doctor`, and `agent-browser` flows affected by web/auth/browser changes.
- Report an evidence table: command, result, duration, exact failure/root cause, and what was not run. Do not edit production code.

### CoderAgent subagent

- Implement exactly one workstream at a time, smallest complete diff, following repo layers: route → service → repository; SQL functions stay atomic; no new dependency or framework without approval.
- Update all affected callers, fixtures, contracts, and tests. Check security guardrails in `AGENTS.md` for every browser/auth/upload change.
- Return files changed, commands run, remaining risks, and any assumption needing user approval.

### CodeReviewer subagent

- Read-only diff review against this plan and audit findings. Check bugs, security guardrails, data-loss risks, test weakening, secret leakage, and issue acceptance criteria.
- Sign off or list blocking defects with file:line and concrete failure case. Do not edit.

### Explore / context subagents

- Read-only. Locate files, callers, contracts, and docs; return paths and lines only. Do not write.

### DocWriter subagent

- Update `docs/FEATURES.md`, `docs/ARCHITECTURE.md`, `docs/SETUP.md`, and issue comments only after behavior is verified. Keep no fabricated status or unsupported claims.

### ExternalScout / Context7

- Use only when a workstream touches current Playwright, SvelteKit, Hono, or Supabase APIs. Fetch current docs; avoid unnecessary API churn.

## Issue handling

None of the four open issues is fully done; **do not close any now**:

- **#109** — no typed provider interface/adapters. Future feature; separate approval.
- **#110** — only canonical dedupe exists; ranking/hard filters/oversampling missing. Future feature plus P0-3/P0-4/P1-4/P1-5 groundwork.
- **#111** — only per-candidate persistence/base states exist; no `partially_completed` or per-provider progress/errors.
- **#119** — partial: CI runs some integration tests, but e2e is absent and no browser is provisioned. P1-1/P1-9 and P0-3/P0-4 tests advance it.

After implementation, re-check each acceptance criterion against code/tests. Close with a comment containing verification evidence only when all criteria pass; otherwise leave open and state the remaining gap.

## Verification gate (before report and before commit)

1. `bun run check` — typecheck, lint, format, unit/integration tests, build.
2. `bun run test:e2e` — required for web/auth/browser changes.
3. DB integration suite with `TEST_DATABASE_URL` and disposable Postgres + `supabase/local-stub.sql` — verify all 7 skipped tests run.
4. `bun run doctor` — check env/tooling when relevant.
5. `agent-browser` manual smoke for affected routes (`/`, `/login`, auth guard; authenticated flow only when credentials are supplied through approved env/session).
6. `graphify update .` after code changes.
7. Review docs against actual behavior; no claim of live provider/field verification unless performed.

## Non-goals / guardrails

- Do not implement #109 provider adapters, relevance ranking, or per-provider progress in this remediation unless separately approved.
- Do not bypass CAPTCHA/TLS/SSRF/approval guardrails to make tests pass.
- Do not commit `.env`, secrets, scratch screenshots, or build output.
- Do not delete untracked files without inspecting them; they may be user work.
- If blocked by missing `TEST_DATABASE_URL`, live provider keys, or authenticated credentials, report the missing names only and finish all deterministic work.

## Immediate next step

Plan is approved. Implementation remains blocked until the user explicitly starts the work. Main AGENT then:

1. starts P0-1 with TestEngineer red tests, then CoderAgent, then CodeReviewer;
2. runs the verification gate after each workstream;
3. reports verification evidence before committing/pushing under repo rules.
