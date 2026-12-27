# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Job seekers running an active search who want their applications in one
trustworthy list, with match reasons they can check and full control over
every submission.

## Product Purpose

Vanguard collects real postings by URL import or manual entry, shows a
rule-based match view against your profile, and tracks each application from
`saved` to `offer`. Success is a clean pipeline: no duplicate postings, no
invented details, no application sent by anyone but you.

## Positioning

A private job search workspace with transparent matching. Every match signal
comes from fixed rules over visible text. The posting stays the source of
truth, and you stay the sender.

## Operating Context

You sign in, maintain a profile and a private PDF resume, and manage jobs
from the dashboard. URL import fetches a public posting through SSRF
guards and returns a preview for your review. Matching recomputes from your
current profile each time you open a job.

Current state: merged to `main` from `feat/workspace-pivot`; local MVP, not
deployed.

## Capabilities and Constraints

- **Manual applications.** No form filling, no auto-submit, no AI. You apply
  on the employer's site.
- **URL import with SSRF protection.** Scheme checks, DNS blocking of
  private and local addresses, redirect re-checks, size and time caps.
- **Duplicate detection.** Canonical URLs, one entry per
  `(user_id, source_url)`.
- **Explainable matching.** Matched and missing skills, role and location
  calls, and evidence lines. No scores invented from thin air.
- **Private resumes.** PDF checks by size, type, and signature; private
  bucket; 60-second signed links.
- **Least-privilege auth.** Verified token identity; every query filters by
  the signed-in user; RLS as backstop.
- **Honest emptiness.** Missing salary, description, or profile fields stay
  empty and report `unknown` where relevant.

## Money, honestly

No pricing, tiers, billing, or revenue exist today. The value to sell later
is time saved and a pipeline users trust. Whether users pay for a hosted
version is a validation question to ask before building billing. See the
money diagram in [README.md](README.md#how-this-can-make-money).

## Brand Commitments

Name: Vanguard. Visual rules live in [docs/DESIGN.md](docs/DESIGN.md) and
`apps/web/src/app.css`: dark matte control-room theme, bone-white primary
actions, hairline borders.

## Evidence on Hand

Code under `apps/web` and `apps/server`, contracts in
`packages/contracts`, feature map in [docs/FEATURES.md](docs/FEATURES.md),
and tests passing under `bun run check` plus `bun run test:e2e`. Absent:
deployments, testimonials, benchmarks, pricing. Future work must not
fabricate them.

## Product Principles

1. You submit every application yourself.
2. Match signals stay explainable from visible source text.
3. Empty states stay empty.
4. Private data stays behind verified identity and signed links.
5. External page content is untrusted data, rendered as text.
