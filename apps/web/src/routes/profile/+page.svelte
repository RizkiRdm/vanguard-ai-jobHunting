<script lang="ts">
  let { data, form } = $props();

  const profile = $derived(data.profile);

  let uploading = $state(false);
  let saving = $state(false);

  function confirmDeleteResume(event: SubmitEvent) {
    if (!confirm('Remove your stored PDF resume?')) {
      event.preventDefault();
    }
  }
</script>

<svelte:head>
  <title>Profile — Vanguard</title>
  <meta
    name="description"
    content="Manage your candidate profile, skills for deterministic matching, and private PDF resume."
  />
</svelte:head>

<div style="margin-bottom: 20px;">
  <h1>Candidate Profile</h1>
  <p class="lead">
    Your skills, target role, and location power Vanguard's deterministic matching rules. Your PDF
    resume is stored privately in Supabase Storage.
  </p>
</div>

{#if form?.error}
  <p class="form-status error" role="alert">{form.error}</p>
{:else if form?.saved}
  <p class="form-status success" role="status">Profile saved.</p>
{:else if form?.uploaded}
  <p class="form-status success" role="status">Resume uploaded to private storage.</p>
{:else if form?.deleted}
  <p class="form-status info" role="status">Resume removed.</p>
{/if}

<div class="dashboard-layout">
  <!-- Profile Details -->
  <section class="panel">
    <div class="panel-header">
      <div>
        <h2 class="panel-title">Profile &amp; Matching Rules</h2>
        <p class="panel-description">
          Used locally to compare against saved job descriptions—never sent to external AI models.
        </p>
      </div>
    </div>

    <form
      method="POST"
      action="?/save"
      onsubmit={() => {
        saving = true;
      }}
    >
      <div class="grid-2">
        <div class="field">
          <label for="full_name">Full name</label>
          <input
            id="full_name"
            name="full_name"
            maxlength="255"
            value={profile?.full_name ?? ''}
            placeholder="Jane Doe"
          />
        </div>
        <div class="field">
          <label for="email">Email</label>
          <input
            id="email"
            name="email"
            type="email"
            maxlength="255"
            value={profile?.email ?? ''}
            placeholder="jane@example.com"
          />
        </div>
      </div>

      <div class="grid-2">
        <div class="field">
          <label for="phone">Phone</label>
          <input
            id="phone"
            name="phone"
            maxlength="50"
            value={profile?.phone ?? ''}
            placeholder="+62 812 0000 0000"
          />
        </div>
        <div class="field">
          <label for="target_role">Target role</label>
          <input
            id="target_role"
            name="target_role"
            maxlength="255"
            value={profile?.target_role ?? ''}
            placeholder="Backend Engineer"
          />
        </div>
      </div>

      <div class="grid-2">
        <div class="field">
          <label for="location">Preferred location</label>
          <input
            id="location"
            name="location"
            maxlength="255"
            value={profile?.location ?? ''}
            placeholder="Jakarta / Remote"
          />
        </div>
        <div class="field">
          <label for="experience_years">Years of experience</label>
          <input
            id="experience_years"
            name="experience_years"
            type="number"
            min="0"
            max="80"
            value={profile?.experience_years ?? ''}
            placeholder="4"
          />
        </div>
      </div>

      <div class="field">
        <label for="expected_salary">Expected salary</label>
        <input
          id="expected_salary"
          name="expected_salary"
          maxlength="100"
          value={profile?.expected_salary ?? ''}
          placeholder="e.g. IDR 25M / month"
        />
      </div>

      <div class="field">
        <label for="skills">
          <span>Skills</span>
          <span class="field-hint">Comma-separated</span>
        </label>
        <input
          id="skills"
          name="skills"
          value={profile?.skills.join(', ') ?? ''}
          placeholder="Go, PostgreSQL, TypeScript, REST API"
        />
        <p class="field-footer">
          Each skill is checked directly against job titles and descriptions with boundary-aware
          matching.
        </p>
      </div>

      <div class="field">
        <label for="summary">Summary</label>
        <textarea
          id="summary"
          name="summary"
          maxlength="4000"
          placeholder="Brief professional summary…"
          value={profile?.summary ?? ''}
        ></textarea>
      </div>

      <button class="btn btn-primary" type="submit" disabled={saving}>
        {saving ? 'Saving…' : 'Save profile'}
      </button>
    </form>
  </section>

  <!-- Private PDF Resume -->
  <section class="panel">
    <div class="panel-header">
      <div>
        <h2 class="panel-title">Resume PDF</h2>
        <p class="panel-description">
          Validated by size (10 MB max) and %PDF- magic bytes. Served only via 60s signed URLs.
        </p>
      </div>
    </div>

    {#if profile?.resume_path}
      <div
        class="listing-card"
        style="display: flex; align-items: center; gap: 12px; margin-bottom: 14px;"
      >
        <div class="pdf-icon">PDF</div>
        <div class="resume-meta">
          <strong>{profile.resume_filename ?? 'resume.pdf'}</strong>
          <span>Stored in private Supabase bucket</span>
        </div>
      </div>

      <div class="btn-row" style="margin-bottom: 18px;">
        <a
          class="btn btn-secondary btn-small"
          href="/profile/resume"
          target="_blank"
          rel="noreferrer noopener"
        >
          View PDF ↗
        </a>
        <form method="POST" action="?/deleteResume" onsubmit={confirmDeleteResume}>
          <button class="btn btn-danger btn-small" type="submit">Remove</button>
        </form>
      </div>
    {:else}
      <div class="empty-state" style="margin-bottom: 16px;">
        <h3>No resume uploaded</h3>
        <p>Upload a PDF resume to keep it ready alongside your applications.</p>
      </div>
    {/if}

    <form
      method="POST"
      action="?/uploadResume"
      enctype="multipart/form-data"
      onsubmit={() => {
        uploading = true;
      }}
    >
      <div class="field">
        <label for="resume-file">
          <span>{profile?.resume_path ? 'Replace resume PDF' : 'Upload resume PDF'}</span>
          <span class="field-hint">Max 10 MB</span>
        </label>
        <input id="resume-file" name="file" type="file" accept="application/pdf,.pdf" required />
      </div>
      <button class="btn btn-secondary" style="width: 100%;" type="submit" disabled={uploading}>
        {uploading ? 'Uploading…' : 'Upload PDF'}
      </button>
    </form>
  </section>
</div>
