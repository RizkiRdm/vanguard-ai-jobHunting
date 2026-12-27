# Tutorial: track your first job

Goal: go from an empty local install to one real job in your pipeline, with a
match view you can verify.

Time: about 10 minutes after setup. You need a Supabase project and a real
job posting URL you can open.

## Before you start

Finish [SETUP.md](SETUP.md) steps 1 to 5. You should have:

- migrations applied (`bun run db:migrate`)
- web app at <http://localhost:5173>
- API at <http://localhost:8000>

## Step 1: create your account

Open <http://localhost:5173/login> and create an account. Confirm the email
if Supabase asks for confirmation, then sign in. The dashboard redirects
signed-out visitors to login.

## Step 2: complete your profile

Open **Profile** and add:

- skills you can defend in an interview (one per entry, as the form asks)
- a target role in plain words, for example `Backend Engineer`
- your location, for example `Jakarta` or `Remote`

Save. The matcher reads these fields. Empty profile fields produce honest
`unknown` results, so fill what applies to you.

## Step 3: add a job by URL

Open **Dashboard** and paste a public job posting URL into **Import from
URL**. Submit.

What happens:

1. The server checks the scheme and resolves the host. Private, loopback,
   and link-local addresses are rejected.
2. The server fetches the page with size and time caps, then re-checks each
   redirect.
3. Schema.org `JobPosting` JSON-LD or page metadata fills a preview.

Review every imported field. Fix anything the page stated badly, then save
the job. If the import fails, type the details manually. Manual entry always
works.

## Step 4: read the match view

Open the job from the dashboard. You will see:

- **matched skills**: profile skills found in the title or description
- **missing skills**: profile skills not found there
- **role match**: `matched`, `unmatched`, or `unknown`
- **location match**: `matched`, `unmatched`, `remote`, or `unknown`
- **evidence**: short lines naming the tokens and text behind each result

No percentage score exists. The evidence lines are the result. If a skill is
listed as missing, search the posting yourself before trusting a gap. Word
choice in the posting decides the match.

## Step 5: move the job through your pipeline

Apply on the employer's site, then return and set the status to `applied`.
Update the status again at each real step:

```text
saved → applied → interview → offer
                  ↘ rejected / withdrawn
```

Add notes while the details are fresh: who you heard from, deadlines the
posting stated, questions for the interview.

## Step 6: check for duplicates

Paste the same posting URL again, with or without tracking parameters.
Vanguard canonicalizes the URL and returns the existing job instead of a
second copy.

## Next steps

- Configure Google sign-in or fix an import error:
  [HOW_TO_GUIDES.md](HOW_TO_GUIDES.md)
- Look up endpoints and statuses:
  [REFERENCE.md](REFERENCE.md)
- Understand why matching uses fixed rules:
  [ARCHITECTURE.md](ARCHITECTURE.md)
