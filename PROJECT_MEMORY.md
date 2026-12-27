# Project Memory

**Last updated:** 2026-12-28 | **Branch:** `main` (pivot merged from
`feat/workspace-pivot`)

## What Vanguard is now

A local-MVP job search workspace: import or manually add real job postings,
read deterministic match evidence against your profile, and track status
from `saved` to `offer`. No AI, no browser agent, no worker, no
auto-submit. Not deployed. No pricing exists.

## Key facts

- Two processes: SvelteKit web (`:5173`) and Hono API (`:8000`). Supabase
  Postgres + private Storage.
- URL import: SSRF-guarded HTTP fetch, JSON-LD/meta extraction, user
  review before save, canonical-URL dedupe.
- Matching: fixed rules in `apps/server/src/modules/jobs/matcher.ts`.
  Matched/missing skills, role and location calls, evidence lines. No
  numeric score.
- Statuses: `saved`, `applied`, `interview`, `offer`, `rejected`,
  `withdrawn` (migration `20260101000008_job_tracker.sql`).
- Gate: `bun run check` PASS and `bun run test:e2e` PASS (6 specs) at
  merge time, 2026-12-27.
- Superseded: pre-pivot AI/browser/worker design. Historical docs carry
  banners. Legacy task tables remain unused in hosted DBs.

## Start here

`README.md` (client view + Mermaid) → `docs/TUTORIAL.md` →
`docs/FEATURES.md` → `docs/ARCHITECTURE.md` → `AGENTS.md`.
