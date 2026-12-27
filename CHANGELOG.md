# Changelog

## [Unreleased]

### Changed

- **Workspace pivot merged to `main`** (from `feat/workspace-pivot`): Vanguard
  is now a job search workspace. URL import (SSRF-guarded) and manual entry
  feed a job inbox with canonical-URL dedupe, deterministic rule-based match
  evidence, and status tracking (`saved` → `offer`). Removed AI SDKs, browser
  agent, task worker, and task queue. Playwright remains for `e2e/` only.
- **Docs rewritten** to the current product: client-first `README.md` with
  workflow and value Mermaid diagrams, Diátaxis set in `docs/`, updated
  `AGENTS.md`. Pre-pivot plans and audits are marked superseded.

### Fixed

- Dashboard `form.importUrl` svelte-check union error (guarded access).
- `stripHtmlToText` now trims spaces after newlines.
- Prettier formatting across pivot files so `bun run check` passes.

---

## [2.0.0] - 2026-12-04

### Fixed

- **Browser state removal**: Eliminated `.browser-state/` cookie persistence; all browser sessions are now ephemeral with isolated contexts per task. Removed `saveState`/`loadState` from browser/session.ts, `STATE_DIR`, file system imports, and `storageState` option. Updated AGENTS.md, ARCHITECTURE.md, REFERENCE.md, and SETUP.md to reflect ephemeral sessions.
- **Contracts typed seam**: Task/Approval payload schemas now discriminated (`kind: 'approval'` with `submit_selector` vs `kind: 'input'`), parsed at boundaries via `parseDiscoveryPayload`/`parseApplyPayload` helpers. Removed inline z-record details. Updated worker.ts to use typed `parseDiscoveryPayload` and submitSelector.
- **Queue seam**: Extracted all raw `public.*` SQL invocations into a single `apps/server/src/infrastructure/queue.ts` owner. All repository.ts wrappers, worker.ts, rateLimit.ts, and gemini.ts now delegate to queue exports (`claimTaskRow`, `retryTask`, `reserveLlmTokens`, `consumeRateLimit`, etc.). Removed 9 raw SQL wrappers from repository.ts.
- **Injection seam for runApplication**: Added `Decide` type with default `defaultDecide` wrapping `generateJson`. Loop calls `decide({prompt, userId, imageBase64})` inside existing try/catch. Worker's `TaskWorker` now accepts `deps` config (`config.claim`, `config.heartbeat`, `config.finish`, `config.reclaim`, `config.runDiscovery`, `config.runApply`). Tests added and verified (4/4 passed).
- **Service rules**: Created `apps/server/src/modules/resumes/service.ts` owning resume validation (`%PDF-` magic bytes, size cap, MIME), upload to Supabase storage with server-generated UUID path, removal of superseded resume, profile updates, Gemini extraction, signed URL (60s), and resume deletion. Refactored `resumes/routes.ts` from 137 to 43 lines. Removed pure delegation `listUserTasks` from tasks service.
- **BFF & envelopes**: All server routes migrated from `{ status: 'success', data }` literals to `c.json(ok(data))` from `@vanguard/contracts`. Web BFF added `toAction(result)` in `api.ts` documenting double-validation pattern (client Zod + server re-parse). Refactored all 8 action handlers in `dashboard/+page.server.ts` (2), `tasks/[id]/+page.server.ts` (3), and `profile/+page.server.ts` (3) to use `toAction`. Added unit test `api.test.js` (4/4 passed).
- **Dead code cleanup**: Deleted `saveState`/`loadState` in browser/session.ts (removed chmod/mkdir/readFile/writeFile imports, STATE_DIR/statePath, storageState option in openSession, BrowserSession.saveState). Deleted unused `DISCOVERY_SYSTEM_PROMPT`. Aliased `ResumeProfileExtraction → ProfileUpdate` in prompts.ts to eliminate duplicate contract definition.

### Changed

- **No more `browser-state/`**: AGENTS.md updated to state "Browser sessions are ephemeral. Browser contexts launch fresh per task; no session cookies or storage state are saved to disk." `.browser-state/` line retained in .gitignore.
- **Tokens + meta**: Added `<title>` + meta description per route (`+layout.svelte`, `+page.svelte`); added `robots.txt` + `favicon.svg` in static/; updated hooks.server.ts to include `/robots.txt` and `/favicon.svg` in `PUBLIC_PATHS`; set `color-scheme` meta to `dark` in app.html; lightened `--steel` token (`#71717a → #94949e`); footer contrast fix in `+page.svelte`; removed login `role="tablist"`; dashboard heading hierarchy fixed (h1 first, then h2s); anime.js deferred behind `requestIdleCallback`/`prefers-reduced-motion`; added svelte:head per route for titles/descriptions.
- **Git workflow**: Main branch policy enforced — only production-ready features merge to `main`; all task work committed on feature branches; zero tolerance for errors on main; staged selective commits with Conventional Commits; every task ends with commit + push to origin.

---

## [2.0.0-beta] - 2026-11-20

### Fixed

- DuckDuckGo TLS cert navigation error (#88): canonical endpoint `https://duckduckgo.com/html/` with fallback + retry loop, unwrap redirect decoding, regression unit tests.
- Google OAuth + email/password login flow (#90): `/auth/callback/+server.ts` code exchange for session cookies with open-redirect protection.

### Added

- Resume upload AI auto-population & dynamic UI states (#91): multimodal Gemini extraction from uploaded PDF resume buffer, schema extraction with validation, profile auto-merge preserving existing user data, dynamic upload progress state machine (`idle → uploading → parsing → success`), mobile-first responsive DaisyUI controls.
- Human-in-the-loop task notifications & resumption (#92): mobile-first dashboard attention banner with direct "Answer & Resume" and "Review & Approve" actions, task view auto-polling every 3s, responsive interactive HITL card with optimistic submission states and submission payload review.
- UI standardization with Tailwind CSS v4 & DaisyUI v5 (#93): PasswordInput.svelte with show/hide toggle and full ARIA accessibility, DaisyUI forms, cards, alerts, badges across app.
- Public responsive landing page at `/` (#94): built with DaisyUI + Anime.js micro-interactions, responsive mobile/tablet/desktop layouts, strict human-in-the-loop guarantee banner, `prefers-reduced-motion` compliance.

---

## [2.0.0-alpha] - 2026-11-18

### Added

- Full TypeScript migration from Python/FastAPI.
- Hono API with auth (`verifyAuth` from `@supabase/server`), rate limits, error handling.
- Drizzle query layer over `postgres.js` (transaction pooler, `prepare:false`).
- Supabase Auth with JWKS verification (`SUPABASE_JWKS_URL`).
- 6 SQL migrations applied to hosted project via pooler URL (`:6543`).
- RLS policies on all user tables + `resumes_own` storage policy.
- Private `resumes` bucket (PDF, 10 MB).
- Task queue: atomic claim (`SKIP LOCKED`), leases, heartbeat, reclaim, retry, approval gate.
- Browser automation (Playwright): per-user contexts, `.browser-state/` (0700/0600), no CDP exposure.
- AI: `generateJson` with Zod validation, token reservation + settlement, budget 429.
- CI workflow updated: Postgres service container + local-stub.sql for integration tests.
- SvelteKit web: login, profile, resume upload, task list/detail, discovery/apply forms, polling.
- Shared contracts (`packages/contracts`).
- Documentation rewrite (Diátaxis): README, SETUP, ARCHITECTURE, REFERENCE, AUDIT, AGENTS.
- Mobile-first dark UI system (#82): docs/DESIGN.md + tokens in app.css, StatusBadge, +error page, dashboard/profile/login/task detail restyled.
- Worker startup env loading fixed (#84): `getEnv()` loads cwd + repo-root `.env` (`REPO_ROOT_ENV`).
- Auth email-confirmation audit (#85): confirmed `public.users` stores no passwords; improved messaging/docs; vitest includes web tests.
- Cloud promotion workflow defined (#86): `supabase/config.toml`, gitignored local state, migration-only promotion.
- `agent-browser` evaluated (0.41.1 POC) (#87): findings + defer recorded; Playwright unchanged.
- DuckDuckGo TLS cert navigation error (#88): canonical endpoint with fallback + retry loop, regression unit tests.
- Routing restructure (#89): public landing page at `/`, authenticated user dashboard moved to `/dashboard`, `PUBLIC_PATHS` updated.
- Google OAuth + email/password login (#90): "Continue with Google" OAuth trigger, `/auth/callback/+server.ts` code exchange.

---
