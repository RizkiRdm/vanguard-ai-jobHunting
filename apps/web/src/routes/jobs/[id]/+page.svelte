<script lang="ts">
  import StatusBadge from '../../../lib/components/StatusBadge.svelte';

  let { data, form } = $props();

  const job = $derived(data.job);
  const match = $derived(data.match);

  const STATUSES = ['saved', 'applied', 'interview', 'offer', 'rejected', 'withdrawn'] as const;
  const WORK_MODES = ['unknown', 'remote', 'hybrid', 'onsite'] as const;

  function confirmDelete(event: SubmitEvent) {
    if (!confirm('Delete this job entry from your workspace?')) {
      event.preventDefault();
    }
  }
</script>

<svelte:head>
  <title>{job.title} — Vanguard</title>
  <meta
    name="description"
    content="Job details, deterministic profile match breakdown, and application tracking."
  />
</svelte:head>

<div style="max-width: 880px; margin: 0 auto;">
  <nav style="margin-bottom: 14px; font-size: 12px; color: var(--fog);">
    <a href="/dashboard">Workspace</a>
    <span aria-hidden="true"> / </span>
    <span>{job.title}</span>
  </nav>

  {#if form?.error}
    <p class="form-status error" role="alert">{form.error}</p>
  {:else if form?.saved}
    <p class="form-status success" role="status">Job details and status saved.</p>
  {/if}

  <!-- Summary Header -->
  <section class="panel">
    <div class="panel-header">
      <div>
        <div style="display: flex; align-items: center; gap: 10px; flex-wrap: wrap;">
          <h1 style="font-size: 28px;">{job.title}</h1>
          <StatusBadge status={job.status} />
        </div>
        <p class="panel-description">
          {job.company ?? 'Unknown company'}{job.location ? ` · ${job.location}` : ''}
          {job.work_mode !== 'unknown' ? ` · ${job.work_mode}` : ''}
        </p>
      </div>
      <a
        class="btn btn-primary btn-small"
        href={job.source_url}
        rel="noreferrer noopener"
        target="_blank"
      >
        Open posting ↗
      </a>
    </div>

    <div class="data-grid">
      <div>
        <span class="data-label">Source type</span>
        <span class="data-value">{job.source_type === 'url_import' ? 'URL import' : 'Manual'}</span>
      </div>
      <div>
        <span class="data-label">Salary</span>
        <span class="data-value">{job.salary_text ?? 'Not stated'}</span>
      </div>
      <div>
        <span class="data-label">Applied at</span>
        <span class="data-value">
          {job.applied_at ? new Date(job.applied_at).toLocaleDateString() : 'Not yet applied'}
        </span>
      </div>
      <div>
        <span class="data-label">Updated</span>
        <span class="data-value">{new Date(job.updated_at).toLocaleDateString()}</span>
      </div>
    </div>
  </section>

  <!-- Deterministic Match Breakdown -->
  <section class="panel">
    <div class="panel-header">
      <div>
        <h2 class="panel-title">Rule-Based Match Breakdown</h2>
        <p class="panel-description">
          Calculated deterministically from your profile skills, target role, and location.
        </p>
      </div>
    </div>

    {#if !match}
      <div class="empty-state">
        <h3>Profile not configured</h3>
        <p>Add your skills and target role in your profile to see deterministic match evidence.</p>
        <a class="btn btn-secondary btn-small" href="/profile">Configure profile</a>
      </div>
    {:else}
      <div class="data-grid" style="margin-bottom: 14px;">
        <div>
          <span class="data-label">Role keywords</span>
          <span class="data-value">{match.role_match}</span>
        </div>
        <div>
          <span class="data-label">Location check</span>
          <span class="data-value">{match.location_match}</span>
        </div>
      </div>

      {#if match.matched_skills.length > 0 || match.missing_skills.length > 0}
        <div style="margin-bottom: 14px;">
          <span class="data-label" style="margin-bottom: 6px;">Skills checked</span>
          <ul class="pill-list">
            {#each match.matched_skills as skill}
              <li class="pill-tag matched">{skill} (found)</li>
            {/each}
            {#each match.missing_skills as skill}
              <li class="pill-tag missing">{skill} (not found)</li>
            {/each}
          </ul>
        </div>
      {/if}

      <div>
        <span class="data-label" style="margin-bottom: 6px;">Evidence</span>
        <ul style="margin: 0; padding-left: 18px; color: var(--chalk); font-size: 12px;">
          {#each match.evidence as line}
            <li style="margin-bottom: 4px;">{line}</li>
          {/each}
        </ul>
      </div>
    {/if}
  </section>

  <!-- Edit & Application Notes -->
  <section class="panel">
    <div class="panel-header">
      <div>
        <h2 class="panel-title">Track &amp; Edit</h2>
        <p class="panel-description">Update application stage, notes, or posting details.</p>
      </div>
    </div>

    <form method="POST" action="?/update">
      <div class="grid-2">
        <div class="field">
          <label for="job-status">Application status</label>
          <select id="job-status" name="status" value={job.status}>
            {#each STATUSES as st}
              <option value={st}>{st}</option>
            {/each}
          </select>
        </div>

        <div class="field">
          <label for="job-mode">Work mode</label>
          <select id="job-mode" name="work_mode" value={job.work_mode}>
            {#each WORK_MODES as wm}
              <option value={wm}>{wm}</option>
            {/each}
          </select>
        </div>
      </div>

      <div class="grid-2">
        <div class="field">
          <label for="job-title">Job title</label>
          <input id="job-title" name="title" required maxlength="200" value={job.title} />
        </div>
        <div class="field">
          <label for="job-company">Company</label>
          <input id="job-company" name="company" maxlength="200" value={job.company ?? ''} />
        </div>
      </div>

      <div class="grid-2">
        <div class="field">
          <label for="job-location">Location</label>
          <input id="job-location" name="location" maxlength="200" value={job.location ?? ''} />
        </div>
        <div class="field">
          <label for="job-salary">Salary</label>
          <input id="job-salary" name="salary_text" maxlength="120" value={job.salary_text ?? ''} />
        </div>
      </div>

      <div class="field">
        <label for="job-notes">Notes &amp; follow-ups</label>
        <textarea
          id="job-notes"
          name="notes"
          maxlength="5000"
          placeholder="Interview dates, recruiter contacts, next follow-up…"
          value={job.notes ?? ''}
        ></textarea>
      </div>

      <div class="field">
        <label for="job-description">Job description (plain text)</label>
        <textarea
          id="job-description"
          name="description"
          maxlength="20000"
          value={job.description ?? ''}
        ></textarea>
      </div>

      <div class="btn-row">
        <button class="btn btn-primary" type="submit">Save changes</button>
      </div>
    </form>

    {#if job.raw_metadata}
      <details class="json-details">
        <summary>Raw imported metadata</summary>
        <pre>{JSON.stringify(job.raw_metadata, null, 2)}</pre>
      </details>
    {/if}
  </section>

  <!-- Delete -->
  <section class="panel">
    <div class="panel-header">
      <div>
        <h2 class="panel-title">Remove Job</h2>
        <p class="panel-description">Permanently delete this entry from your workspace.</p>
      </div>
      <form method="POST" action="?/delete" onsubmit={confirmDelete}>
        <button class="btn btn-danger btn-small" type="submit">Delete job</button>
      </form>
    </div>
  </section>
</div>
