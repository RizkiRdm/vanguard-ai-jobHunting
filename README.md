# Vanguard

Keep every job application in one list you control. Paste a posting link,
review what Vanguard fetched, save it, move it from `saved` to `offer`, and
apply on the employer's own site when you are ready.

> Status: local MVP, merged to `main`, not deployed. No pricing, customer
> results, or hosted demo exist yet. This README does not invent them.

## What you get

- **One inbox for real postings.** Paste a job posting URL or type the details
  yourself. Vanguard fetches public posting data for your review before
  anything is saved.
- **No duplicate pile-up.** The same posting URL lands once per account, even
  when the link carries tracking parameters.
- **A match view you can check.** Your profile skills, target role, and
  location are compared with the posting text by fixed rules. You see which
  skills matched, which skills are missing, and the evidence behind each call.
- **A pipeline you move yourself.** `saved → applied → interview → offer`,
  plus `rejected` and `withdrawn`, with notes on each job.
- **Private files.** Your resume stays in a private bucket and reaches you
  through short-lived signed links.
- **Manual applications only.** Vanguard does not fill forms for you and does
  not submit applications. You apply on the employer's site.

## How a job moves through Vanguard

```mermaid
flowchart LR
    A[Find a posting<br/>on a company career page] --> B{Paste URL or<br/>add manually?}
    B -->|Paste URL| C[Fetch posting preview<br/>public page only]
    C --> D[Review imported fields<br/>title, company, location]
    B --> D
    D --> E{Already saved?}
    E -->|Yes| F[Open saved copy<br/>no duplicate]
    E -->|No| G[Save job to inbox]
    F --> H[Read match evidence<br/>matched / missing skills]
    G --> H
    H --> I[Apply on employer site<br/>you submit it]
    I --> J[Move status<br/>applied]
    J --> K[Interview]
    K --> L[Offer]
    K --> M[Rejected / withdrawn]
```

Read the diagram left to right. Each step keeps a human decision in front of
it: review the import, read the match evidence, submit the application
yourself, then update the status.

## How this can make money

The diagram below separates value that exists today from pricing models that
still need validation. No plan, price, or revenue figure is live.

```mermaid
flowchart LR
    subgraph TODAY["Today, local MVP"]
        T1[Job seeker tracks<br/>applications in one list]
        T2[Less spreadsheet work<br/>and fewer lost postings]
        T3[Match evidence helps<br/>choose where to apply]
        T1 --> T2 --> T3
    end
    subgraph COSTS["Running costs to cover"]
        C1[Hosted database<br/>and file storage]
        C2[App hosting<br/>and support time]
    end
    subgraph PROPOSED["Proposed, not built or priced"]
        P1{Will users pay?}
        P2[Free tier for a small tracker<br/>plus a paid tier for heavier use]
        P3[Team / coach accounts<br/>only if users ask]
        P1 -->|Yes, after interviews| P2
        P2 --> P3
    end
    T3 --> P1
    C1 --> P1
    C2 --> P1
```

Client takeaway: the product value is time saved and a trustworthy pipeline.
Money comes later, only if interviews show people will pay for a hosted
version. Billing, tiers, and prices are future decisions.

## Five-minute path

```bash
bun install
cp .env.example .env      # fill in Supabase and the pooler URL
bun run db:migrate        # applies supabase/migrations/*.sql in order
```

Run the app in two terminals:

```bash
bun run dev:web           # http://localhost:5173
bun run dev:server        # http://localhost:8000
```

Create an account, complete your profile, then import or add your first job
from the dashboard. Full setup: [docs/SETUP.md](docs/SETUP.md). First run:
[docs/TUTORIAL.md](docs/TUTORIAL.md).

## For builders

| Layer    | Choice                                                         |
| -------- | -------------------------------------------------------------- |
| Web      | SvelteKit 3, Svelte 5, TypeScript strict                       |
| API      | Hono on Node.js 22                                             |
| Database | Supabase Postgres, Drizzle as the query layer, SQL migrations  |
| Auth     | Supabase Auth; server verifies tokens against the project JWKS |
| Files    | Supabase Storage, private bucket, signed URLs only             |

The web app never calls the API from the browser. SvelteKit server code
holds the session cookie and forwards requests with your bearer token.

## Checks

```bash
bun run check             # typecheck + lint + format:check + test + build
bun run doctor            # node, deps, lockfile, env names, migrations
bun run test:e2e          # Playwright web specs
```

Run `bun run check` before calling a change done. Run `bun run test:e2e`
for web or auth changes.

## Layout

```text
apps/web/                SvelteKit UI (routes, server actions, session cookie)
apps/server/src/         Hono API, modules, HTTP import, matcher
packages/contracts/      Zod schemas shared by web and server
supabase/migrations/     schema, RLS policies, storage bucket
docs/                    tutorial, how-to, reference, explanation
```

## Security in plain terms

- Identity comes from a verified Supabase token. A user id in a request body
  is never trusted.
- Every job, profile, and resume query filters on the signed-in user.
- URL import accepts `http` and `https` only, blocks private and local
  network addresses, re-checks redirects, and caps size and time.
- Resumes are checked by size, file type, and PDF signature, stored under a
  server-generated name, and served by signed link.
- Imported posting text is untrusted data. Pages render it as text.

## Documentation

Diátaxis index: [docs/README.md](docs/README.md)

- Tutorial: [docs/TUTORIAL.md](docs/TUTORIAL.md)
- How-to guides: [docs/SETUP.md](docs/SETUP.md),
  [docs/HOW_TO_GUIDES.md](docs/HOW_TO_GUIDES.md)
- Reference: [docs/REFERENCE.md](docs/REFERENCE.md),
  [docs/FEATURES.md](docs/FEATURES.md)
- Explanation: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
