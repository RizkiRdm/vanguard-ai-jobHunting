# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Job seekers managing an active search who want structured application tracking,
canonical duplicate detection, and explainable rule-based matching without handing
control or credentials to an AI auto-apply bot.

## Product Purpose

Vanguard is a personal job search workspace. Users collect real job listings via
SSRF-guarded URL import or manual entry, inspect transparent rule-based match
breakdowns against their profile, and track every application from `saved` through
`applied`, `interview`, `offer`, `rejected`, or `withdrawn`. Success means a clean,
verifiable pipeline with zero fabricated listings and zero unchecked applications.

## Positioning

A privacy-conscious, open-source job search workspace with transparent matching rules
and a user-controlled application pipeline. Every match signal is derived from
explicit rules and source text—never black-box AI scores or automated form
submissions.

## Operating Context

The user signs in via Supabase Auth, maintains a structured candidate profile and
private PDF resume, and manages job entries from the dashboard. URL imports fetch
public job pages through an SSRF-guarded HTTP pipeline that extracts Schema.org
`JobPosting` JSON-LD or HTML metadata for user review before saving, with manual
entry always available as a fallback. Developers run the SvelteKit web app and Hono
API locally; Postgres and private file storage are hosted on Supabase.

Current state: MVP in active pivot on `feat/workspace-pivot`, not deployed.

## Capabilities and Constraints

- **No AI, no auto-apply:** Vanguard contains no LLM SDKs, no prompt pipelines, no
  browser automation agent, and no background task worker.
- **URL import with SSRF protection:** HTTP import validates `http`/`https` schemes,
  resolves DNS to block loopback/private/link-local IPs, re-checks redirects, and
  enforces timeouts and response size caps.
- **Duplicate detection:** Job URLs are canonicalized (tracking parameters stripped,
  host lowercased, trailing slash normalized) and enforced via `(user_id, source_url)`
  uniqueness.
- **Rule-based matching:** Profile skills, target role, location, and experience
  keywords are compared deterministically against job details and descriptions,
  reporting matched items, unmatched items, and source evidence—never fabricated
  probabilities.
- **Private resume storage:** Resume PDFs are checked by size, MIME type, and
  `%PDF-` magic bytes, stored in a private bucket under server-generated names, and
  served via short-lived signed URLs.
- **Least-privilege auth:** Identity comes only from a verified Supabase access
  token. Every user-owned read and write filters on the authenticated `user_id`; RLS
  is a backstop, not authorization.
- **Untrusted external content:** Imported page content and job descriptions are
  treated strictly as data and rendered as plain text (never `{@html}`).

## Brand Commitments

Name: Vanguard. Visual and component rules live in `docs/DESIGN.md` and
`apps/web/src/app.css`: dark matte-black control-room aesthetic (`#0b0c0e` void,
`#131416` graphite, `#f2f2f2` bone primary CTA, `0.5px` hairlines, weight-400
headlines).

## Evidence on Hand

`README.md`, `docs/FEATURES.md`, `docs/DESIGN.md`, `docs/pivot-plan-job-search-workspace-2026-12-24.md`,
and the SvelteKit/Hono source under `apps/web` and `apps/server`. Absent: customer
testimonials, benchmarks, pricing, and a hosted deployment — future work must not
fabricate them.

## Product Principles

1. **User-controlled pipeline:** Users review and submit every application manually;
   Vanguard never applies on their behalf.
2. **Transparent deterministic matching:** Every match signal is explainable from
   explicit rules and visible source data.
3. **Honest data:** Never fabricate listings, employers, salaries, match scores, or
   outcomes; empty states stay empty.
4. **Least privilege:** Verified identity on every request, private file storage, no
   secret exposure to the client.
5. **Untrusted by default:** External HTML/JSON-LD from job pages is sanitized and
   treated strictly as untrusted data.
