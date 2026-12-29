# How-to guides

Recipes for specific tasks. For first principles, read
[ARCHITECTURE.md](ARCHITECTURE.md). For exact shapes, read
[REFERENCE.md](REFERENCE.md).

## 1. Configure Google sign-in

1. In Supabase Dashboard → Authentication → Providers, enable Google and add
   your Google client ID and secret.
2. Add the callback to the provider redirect list:
   `http://localhost:5173/auth/callback` locally, your real origin when
   deployed.
3. Sign in from `/login` with Google. The callback exchanges the code for a
   session cookie and returns you to `/dashboard`.

Tokens never go in URLs. The session cookie stays `HttpOnly`.

## 2. Configure password reset and email redirects

Password reset and sign-up confirmation emails link to
`/auth/callback?next=/reset-password` (or `/auth/callback` for sign-up).
Supabase only honours that redirect when its origin is allowlisted; otherwise
it falls back to the dashboard **Site URL**.

1. In Supabase Dashboard → Authentication → URL Configuration, set **Site
   URL** to your app origin (e.g. `http://localhost:5173` locally, your real
   origin when deployed).
2. Add **Redirect URLs** for `http://localhost:5173/**` (and
   `<production-origin>/**`).
3. From `/login`, choose **Forgot password?**, open the emailed link, and set
   a new password on `/reset-password`.

Local `supabase/config.toml` already allows `http://localhost:5173/**`.

## 3. Import a job that fails URL import

Import fails for common reasons: the page blocks automated fetchers, the
posting renders with JavaScript only, DNS resolves to a blocked address, or
the page exceeds the size or time cap.

Fix by hand:

1. Open the posting in your browser.
2. In **Add Job Manually**, enter title, company, location, work mode, and
   salary text exactly as the posting states them.
3. Paste the description. Keep the canonical posting URL in `source_url` so
   duplicate detection works later.
4. Save, then read the match evidence on the job page.

Never invent a salary or requirement the posting omits. Leave the field
empty.

## 3. Read a match result

Open the job. Check each line against the posting text:

- `matched_skills` — your profile skills found in the title or description,
  using whole-term matching.
- `missing_skills` — your profile skills not found there.
- `role_match` — target-role keywords compared with the job title.
- `location_match` — `remote` when the job is remote, otherwise token
  overlap between profile location and job location.
- `evidence` — the counts and tokens behind the four results above.

`unknown` means a profile field was empty. Complete your profile and reopen
the job. Match results recompute from current profile data on each view.

## 4. Move a job through the pipeline

On the dashboard or job page, set the status to the step you actually
reached:

```text
saved → applied → interview → offer
                  ↘ rejected / withdrawn
```

Add a note at each move. `applied_at` records when you mark a job applied.
Filters on the dashboard narrow the list by status, work mode, and text
search.

## 5. Upload or replace a resume

1. Open **Profile**.
2. Upload a PDF. The server checks the 10 MB cap, the PDF MIME type, and the
   `%PDF-` signature, then stores the file under a server-generated name in
   the private `resumes` bucket.
3. View the resume through the signed link (60 seconds). Downloading or
   sharing links after expiry fails by design.
4. Delete from the profile page to remove the stored file and clear the
   profile reference.

## 6. Add a database migration

1. Create `supabase/migrations/YYYYMMDDHHMMSS_short_name.sql` with the next
   unused prefix. Current head is `20260101000008_job_tracker.sql`.
2. Write additive SQL: tables, columns, indexes, RLS policies with `USING`
   and `WITH CHECK`, grants revoked from `anon` and `authenticated` where
   functions are server-only.
3. Apply with `bun run db:migrate`.
4. Mirror query-facing types in `apps/server/src/db/schema.ts`. SQL files
   stay the schema. RLS and triggers cannot live in the Drizzle mirror.
5. Run `bun run check`.

## 7. Run tests

```bash
bun run check        # full gate, same as CI
bun run test:e2e     # landing, login, auth guard, health
bun run doctor       # explain a broken local setup
```

Useful unit suites: `modules/jobs/matcher.test.ts` for matching rules,
`infrastructure/http/job-import.test.ts` and `url-policy.test.ts` for import
and SSRF rules, `config/env.test.ts` for startup validation.

## 8. Debug a failing import locally

1. Reproduce with the same URL from the dashboard error message.
2. Check the scheme: only `http` and `https` pass.
3. Check DNS: private, loopback, and link-local results are blocked.
4. Check redirects: every hop is re-validated.
5. Read `apps/server/src/infrastructure/http/job-import.ts` and
   `url-policy.ts`, then run their suites:
   `bunx vitest run apps/server/src/infrastructure/http/`
6. If the page needs JavaScript or blocks fetchers, use manual entry
   (section 3). Do not add a headless-browser fetcher without a product
   decision recorded in [ARCHITECTURE.md](ARCHITECTURE.md).
