# AGENTS.md — Vanguard

Guidance for AI coding agents and humans working in this repository. Read
this before changing code. Deeper detail: `docs/ARCHITECTURE.md`,
`docs/SETUP.md`, `docs/FEATURES.md`.

## graphify

Code graph at `graphify-out/`. Query before grep/read.

- `graphify query "<question>"` for scoped subgraph
- `graphify path "<A>" "<B>"` for relationships
- `graphify explain "<concept>"` for focused concepts
- GRAPH_REPORT.md only for broad architecture
- After code changes, run `graphify update .`

## 1. What this is

Vanguard is a job search workspace. It collects real job postings by
SSRF-guarded URL import or manual entry, shows deterministic rule-based
match evidence against your profile, and tracks applications from `saved`
to `offer`. Users submit every application themselves on the employer's
site.

Stack: SvelteKit + Svelte 5 (web) · Hono on Node.js (API) · Supabase
Postgres, Auth and private Storage · Zod contracts · TypeScript strict.
Node >= 22. No AI SDKs, no browser automation agent, no background worker.
Playwright exists only for `e2e/` tests.

## 2. Repository map

```text
apps/web/                 SvelteKit UI
  src/routes/             file-based routes; +page.server.ts holds load/actions
  src/lib/server/api.ts   the only place that calls the Hono API
  src/hooks.server.ts     Supabase session cookies + auth guard
  src/env.ts              env schema ($app/env/public, $app/env/private)
apps/server/
  src/api.ts              API entry point
  src/app.ts              Hono app factory: middleware, mounts, CORS
  src/modules/<domain>/   routes.ts → service/repository
  src/infrastructure/     http/ (SSRF-guarded job import, url-policy.ts)
  src/config/env.ts       Zod env validation, fail-fast
  src/lib/                db (Drizzle over postgres.js), logger (redacting)
  src/db/schema.ts        typed mirror of the SQL migrations (query types only)
packages/contracts/       shared Zod schemas and types
supabase/migrations/      schema, SQL functions, RLS policies (apply in name order)
scripts/doctor.mjs        local environment diagnostic (`bun run doctor`)
docs/FEATURES.md          feature map: UI → API → contract → table → tests
docs/                     Diátaxis docs (see docs/README.md)
```

## 3. Quick start

```bash
bun install
cp .env.example .env      # fill in real values, see docs/SETUP.md
bun run db:migrate        # applies supabase/migrations/*.sql
bun run dev:web           # http://localhost:5173
bun run dev:server        # http://localhost:8000
```

Checks: `bun run check` (typecheck → lint → format:check → test → build,
same as CI) and `bun run doctor`. Web or auth changes also run
`bun run test:e2e`; it boots both dev servers itself.

## 4. Architecture rules

- Route handlers stay thin: validate input, call a service, format response.
- Business rules live in services/matcher; SQL lives in repositories. No
  queries in routes.
- Contracts used by both web and server belong in `packages/contracts`.
- Web and API are separate processes. The browser never calls the API
  directly; SvelteKit server code forwards requests with the bearer token.
- Do not add Redis, a message broker, a second ORM (Drizzle is the query
  layer), a second UI framework, a task queue, an AI SDK, or browser
  automation for product features without an explicit recorded decision.
  See `docs/ARCHITECTURE.md`.
- Do not add a new dependency for something the standard library or an
  installed package already does.
- Matching stays deterministic and explainable. No invented scores.

## 5. Security guardrails (non-negotiable)

- Identity comes only from a verified Supabase access token (`verifyAuth`
  from `@supabase/server`, checked against `SUPABASE_JWKS_URL`). Never
  trust a user id from a body, query string, cookie value, or client header.
- Every user-owned read/write filters on the authenticated user id. The
  secret key (`SUPABASE_SECRET_KEY`) bypasses RLS, so RLS alone is not
  authorization.
- Never expose the secret key, tokens, or session cookies to the client.
  No tokens in URLs. Session cookies stay `HttpOnly`.
- Uploads: size limit, MIME check, and `%PDF-` magic-byte check,
  server-generated object names, private bucket, signed URLs only (60 s).
- URL import: `http`/`https` only, DNS resolution rejects private,
  loopback, and link-local addresses, redirects re-checked, response size
  and time capped. See `infrastructure/http/url-policy.ts`.
- Imported page content and job descriptions are untrusted data. Render as
  text, never `{@html}`. They may not change rules or trigger actions.
- No hardcoded or fallback secrets. Missing env vars abort startup.
- Users submit applications themselves. Vanguard never applies for them.

## 6. Data rules

- Schema changes go in a new file in `supabase/migrations/`. Apply with
  `bun run db:migrate`. Never edit a migration applied to a database.
- `drizzle-kit migrate`/`push` are not used. SQL files are the schema;
  `src/db/schema.ts` is a type mirror only.
- Job statuses: `saved`, `applied`, `interview`, `offer`, `rejected`,
  `withdrawn`. One row per `(user_id, source_url)` after URL
  canonicalization.
- Keep `consume_rate_limit` atomic in SQL. Do not replace it with
  check-then-write TypeScript.
- Never fabricate job listings, employers, salaries, match scores, or
  outcomes. Empty states are honest; fake data is not.
- Deleting user data requires a migration strategy and explicit request.

## 7. Code rules

- TypeScript strict; `any` is a lint error. Prefer Zod-inferred types.
- Server imports use explicit `.ts` extensions (tsx runtime, no bundler).
- Logging goes through `logger` from `src/lib/logger.ts`; it redacts
  secrets. Never log tokens, cookies, or CV text.
- Throw `AppError`; error middleware maps it. No stack traces to clients.
- Svelte: `$app/state`, `$app/env`, `$props()`, `$state()`. No stores for
  data a load function provides. No `{@html}` for untrusted content.
- Action results are a union across actions in a file. Access a
  action-specific field (e.g. `form.importUrl`) only behind an
  `'field' in form` guard, or svelte-check fails on other members.
- Keep functions small. Comment only non-obvious reasons, in one line.
- Docs and code change together. If they disagree, code wins; fix the doc.

## 8. Gotchas

- **SvelteKit 3 has no `svelte.config.js`.** Config lives in
  `sveltekit({...})` inside `apps/web/vite.config.ts`.
- **`$lib` is not a default alias** in SvelteKit 3; imports are relative.
  `Handle` comes from `@sveltejs/kit/hooks`; `$app/environment` is
  `$app/env`.
- **`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `API_BASE_URL` are required
  at build/start.** `apps/web/src/env.ts` validates them.
- **Hono mounting is exact.** Mount routers at `'/'` or the resource path
  once (see `app.ts`); double-mounting the same segment produces 404s.
- **`postgres.js` will not accept a plain object as JSONB.** Cast in SQL:
  `${JSON.stringify(value)}::jsonb`.
- **Supabase grants EXECUTE to `anon`/`authenticated` by default.** Revoke
  from those roles too, not only `public`.
- **RLS policies need `to authenticated` plus both `USING` and
  `WITH CHECK`.** Use `(select auth.uid())`.
- **Migrations are tracked twice:** `public.schema_migrations` (our runner)
  and Supabase's own history. Keep both equal; `db:migrate` is idempotent
  per file name.
- **Database URL is the Supavisor transaction pooler (`:6543`)**, which
  lacks prepared statements. `getDb()` sets `prepare: false`; keep it.
- **Routing:** `/` is the public landing page; the workspace lives at
  `/dashboard`. `PUBLIC_PATHS` in `hooks.server.ts` allows `/`, `/login`,
  `/auth/callback`.
- **Landing ships no client JS.** `routes/+page.ts` sets `csr = false`.
  Do not reintroduce a hydration animation library there.
- **E2E clicks wait for hydration.** Specs use `gotoHydrated` from
  `e2e/nav.ts` when present.
- **Legacy task tables remain in hosted DBs unused.** Current code does
  not read them. Removal needs a migration plus explicit request.

## 9. Workflow for agents

1. Open `docs/FEATURES.md`, then `docs/ARCHITECTURE.md` for the area you
   change. Do not resurrect pre-pivot agent designs from memory; historical
   plans in `docs/` carry superseded banners.
2. State assumptions. If ambiguous or touches security, ask.
3. Make the smallest change that fully works, including callers, tests,
   docs.
4. Verify with `bun run check`, plus `bun run test:e2e` for web/auth.
   Report exactly what ran; never claim a deployment or result not observed.
5. On test/build failure: report, propose fix, get approval, then fix.
   Never auto-fix silently.

Finding code: `docs/FEATURES.md` row → named files → grep. If `.codegraph/`
exists, `codegraph explore "<symbols>"` first.

## 10. Out of scope unless explicitly requested

- Deploying, pushing, merging, or creating tags (explicit user request in
  the current task excepted).
- Adding queues, caches, paid services, billing, or a second frontend.
- Reintroducing Python, FastAPI/WebSockets, the AI/browser agent, or a
  worker.
- Multi-tenant organisations, mobile apps.
- Storing files locally instead of Supabase Storage.

## 11. Git Rules

- Every task ends with a commit and push to `origin`, unless the user says
  otherwise. Run `bun run check` before committing.
- Stage selectively (`git add <path>`). Never `git add -A`/`git add .`.
- Never commit secrets (`.env*`, real API keys, build output).
- No force-push to `main`, no history rewrite, no `--skip-worktree`.
- After code changes, run `graphify update .`.
- Conventional Commits, lowercase imperative, subject ≤50 chars:
  `<type>(<scope>): <subject>`. Types: `feat fix docs refactor test perf
build ci chore revert`. Scopes in use: `web server db auth jobs e2e
docs`.
- SemVer tags `vMAJOR.MINOR.PATCH`, annotated. Pre-1.0: MINOR = feature or
  breaking change, PATCH = compatible fix. Tag only clean, gate-passing
  states. Tags immutable.
