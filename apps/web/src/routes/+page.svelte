<svelte:head>
  <title>Vanguard — Deterministic Job Search Workspace</title>
  <meta
    name="description"
    content="A privacy-conscious job search workspace with transparent matching rules and a user-controlled application pipeline."
  />
  <meta property="og:title" content="Vanguard — Deterministic Job Search Workspace" />
  <meta property="og:type" content="website" />
  <meta
    property="og:description"
    content="Collect real job listings, inspect rule-based skill matching, and track every application manually without AI or auto-apply."
  />
</svelte:head>

<div
  class="landing-page"
  style="display: flex; flex-direction: column; gap: 64px; padding: 24px 0 48px;"
>
  <!-- Hero -->
  <section class="hero" style="display: flex; flex-direction: column; gap: 18px; max-width: 760px;">
    <div class="animate-fade-in">
      <span class="pill-tag" style="color: var(--chalk);">
        Zero AI · Zero auto-apply · User-controlled pipeline
      </span>
    </div>

    <h1 class="animate-fade-in">
      Organize your job search.<br />
      <span style="color: var(--arc-blue);">Keep every decision yours.</span>
    </h1>

    <p class="lead animate-fade-in">
      Vanguard is a personal job search workspace. Import job URLs or add roles manually, inspect
      transparent rule-based matching against your profile, and track every application from saved
      to offer.
    </p>

    <div class="btn-row animate-fade-in" style="margin-top: 6px;">
      <a href="/login?mode=signup" class="btn btn-primary">Get started free</a>
      <a href="/login" class="btn btn-secondary">Sign in to workspace</a>
    </div>
  </section>

  <!-- Illustrative Workspace Preview -->
  <section class="panel animate-fade-in" aria-label="Illustrative workspace preview">
    <div
      class="panel-header"
      style="border-bottom: 0.5px solid var(--hairline); padding-bottom: 12px;"
    >
      <div>
        <h2 class="panel-title">Transparent matching, not black-box scores</h2>
        <p class="panel-description">
          Illustrative workspace preview — Vanguard shows exact matched and missing profile skills
          rather than invented probabilities.
        </p>
      </div>
      <span class="status applied">applied</span>
    </div>

    <div class="grid-2">
      <div class="listing-card">
        <div
          style="display: flex; justify-content: space-between; gap: 10px; align-items: flex-start;"
        >
          <div>
            <h3>Backend Engineer (Platform)</h3>
            <p>Example Systems · Remote</p>
          </div>
          <span class="pill-tag">url import</span>
        </div>
        <p style="margin-top: 10px;">
          Rule check: 2 of 3 profile skills found in job description. Target role keywords matched
          in title.
        </p>
      </div>

      <div class="listing-card">
        <span class="data-label">Rule-based match breakdown</span>
        <ul class="pill-list" style="margin-top: 8px;">
          <li class="pill-tag matched">Go (matched)</li>
          <li class="pill-tag matched">PostgreSQL (matched)</li>
          <li class="pill-tag missing">GraphQL (not found)</li>
        </ul>
        <p style="margin-top: 10px;">
          Source evidence is always visible so you decide whether to apply manually.
        </p>
      </div>
    </div>
  </section>

  <!-- 4-Step Workflow -->
  <section>
    <div style="margin-bottom: 20px;">
      <h2>How Vanguard works</h2>
      <p class="lead">
        Four deterministic steps from collecting a listing to tracking its outcome.
      </p>
    </div>

    <div class="grid" style="grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));">
      <div class="panel" style="margin-bottom: 0;">
        <span class="micro" style="color: var(--arc-blue);">01 / COLLECT</span>
        <h3 style="margin: 8px 0 6px;">URL Import or Manual</h3>
        <p class="muted" style="font-size: 12px; margin: 0;">
          Extract Schema.org JobPosting metadata via SSRF-guarded HTTP fetch, or fill fields
          manually.
        </p>
      </div>

      <div class="panel" style="margin-bottom: 0;">
        <span class="micro" style="color: var(--arc-blue);">02 / DEDUPLICATE</span>
        <h3 style="margin: 8px 0 6px;">Canonical URL Identity</h3>
        <p class="muted" style="font-size: 12px; margin: 0;">
          Tracking parameters are stripped and URLs normalized so the same role is never saved
          twice.
        </p>
      </div>

      <div class="panel" style="margin-bottom: 0;">
        <span class="micro" style="color: var(--arc-blue);">03 / MATCH</span>
        <h3 style="margin: 8px 0 6px;">Explainable Rules</h3>
        <p class="muted" style="font-size: 12px; margin: 0;">
          Compare your skills, target role, and location against the posting with zero AI guesswork.
        </p>
      </div>

      <div class="panel" style="margin-bottom: 0;">
        <span class="micro" style="color: var(--mint);">04 / TRACK</span>
        <h3 style="margin: 8px 0 6px;">Manual Pipeline</h3>
        <p class="muted" style="font-size: 12px; margin: 0;">
          Apply directly on the employer's site and track progress from saved to applied, interview,
          and offer.
        </p>
      </div>
    </div>
  </section>

  <!-- Architecture & Privacy -->
  <section>
    <div style="margin-bottom: 20px;">
      <h2>Built for privacy and clarity</h2>
      <p class="lead">Minimal infrastructure with strict user data isolation.</p>
    </div>

    <div class="grid" style="grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));">
      <div class="panel" style="margin-bottom: 0;">
        <h3 style="margin-bottom: 6px;">Supabase Auth &amp; Private Storage</h3>
        <p class="muted" style="font-size: 12px; margin: 0;">
          Email or Google OAuth sign-in. Resume PDFs are validated by magic bytes and served only
          via 60-second signed URLs.
        </p>
      </div>

      <div class="panel" style="margin-bottom: 0;">
        <h3 style="margin-bottom: 6px;">Row-Level Isolation</h3>
        <p class="muted" style="font-size: 12px; margin: 0;">
          Every query filters by verified user identity, backed by Postgres Row-Level Security
          policies.
        </p>
      </div>

      <div class="panel" style="margin-bottom: 0;">
        <h3 style="margin-bottom: 6px;">Untrusted Content Handling</h3>
        <p class="muted" style="font-size: 12px; margin: 0;">
          External job pages are fetched behind strict SSRF IP/DNS rules and rendered strictly as
          plain text.
        </p>
      </div>
    </div>
  </section>
</div>
