<script lang="ts">
  import StatusBadge from '../../lib/components/StatusBadge.svelte';

  let { data, form } = $props();

  const jobs = $derived(data.jobs ?? []);
  const filters = $derived(data.filters);
  const imported = $derived(form?.imported ?? null);

  let importing = $state(false);
  let saving = $state(false);

  const STATUSES = ['saved', 'applied', 'interview', 'offer', 'rejected', 'withdrawn'] as const;
  const WORK_MODES = ['unknown', 'remote', 'hybrid', 'onsite'] as const;
</script>

<svelte:head>
  <title>Workspace — Vanguard</title>
  <meta
    name="description"
    content="Collect job postings, review deterministic skill matches, and track your application pipeline."
  />
</svelte:head>

<div style="margin-bottom: 20px;">
  <h1>Job Workspace</h1>
  <p class="lead">
    Collect job postings via URL import or manual entry, inspect rule-based matches, and manage
    every application stage yourself.
  </p>
</div>

{#if form?.error}
  <p class="form-status error" role="alert">{form.error}</p>
{/if}
{#if form?.created}
  <p class="form-status success" role="status">
    {form.duplicate
      ? 'Job already exists in your workspace (canonical URL matched).'
      : 'Job saved to workspace.'}
    <a href="/jobs/{form.created}">Open job detail</a>.
  </p>
{/if}
{#if form?.statusUpdated}
  <p class="form-status info" role="status">Application status updated.</p>
{/if}
{#if imported}
  <p class="form-status info" role="status">
    Extracted fields via {imported.extractor === 'jsonld'
      ? 'Schema.org JobPosting'
      : imported.extractor === 'meta'
        ? 'page metadata'
        : 'URL fallback'}. Review and edit below before saving.
  </p>
{/if}

<div class="dashboard-layout">
  <!-- Primary Column: Pipeline & Filters -->
  <section class="panel">
    <div class="panel-header">
      <div>
        <h2 class="panel-title">Application Pipeline</h2>
        <p class="panel-description">
          {jobs.length}
          {jobs.length === 1 ? 'listing' : 'listings'} shown. Click any role for rule-based match details
          and notes.
        </p>
      </div>
    </div>

    <!-- Filters -->
    <form method="GET" action="/dashboard" style="margin-bottom: 16px;">
      <div class="grid-2" style="margin-bottom: 10px;">
        <div class="field" style="margin-bottom: 0;">
          <label for="filter-q">Search</label>
          <input
            id="filter-q"
            name="q"
            value={filters.q}
            placeholder="Title, company, skill, location…"
          />
        </div>
        <div class="grid-2">
          <div class="field" style="margin-bottom: 0;">
            <label for="filter-status">Status</label>
            <select id="filter-status" name="status" value={filters.status}>
              <option value="">All statuses</option>
              {#each STATUSES as st}
                <option value={st}>{st}</option>
              {/each}
            </select>
          </div>
          <div class="field" style="margin-bottom: 0;">
            <label for="filter-mode">Work mode</label>
            <select id="filter-mode" name="work_mode" value={filters.work_mode}>
              <option value="">All modes</option>
              {#each WORK_MODES as wm}
                <option value={wm}>{wm}</option>
              {/each}
            </select>
          </div>
        </div>
      </div>
      <div class="btn-row">
        <button class="btn btn-secondary btn-small" type="submit">Apply filters</button>
        {#if filters.q || filters.status || filters.work_mode}
          <a class="btn btn-quiet btn-small" href="/dashboard">Clear</a>
        {/if}
      </div>
    </form>

    {#if data.jobsError}
      <p class="form-status error" role="alert">{data.jobsError}</p>
    {:else if jobs.length === 0}
      <div class="empty-state">
        <h3>No job listings yet</h3>
        <p>Import a job posting URL or add a role manually on the right to start your pipeline.</p>
      </div>
    {:else}
      <ul class="listing-list">
        {#each jobs as job (job.id)}
          <li class="listing-card">
            <div class="task-card-main">
              <div class="task-copy">
                <div
                  style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 4px;"
                >
                  <h3>
                    <a href="/jobs/{job.id}" style="color: var(--snow); text-decoration: none;">
                      {job.title}
                    </a>
                  </h3>
                  <StatusBadge status={job.status} />
                </div>
                <p>
                  {job.company ?? 'Unknown company'}{job.location ? ` · ${job.location}` : ''}
                  {job.work_mode !== 'unknown' ? ` · ${job.work_mode}` : ''}
                  {job.salary_text ? ` · ${job.salary_text}` : ''}
                </p>
                {#if job.description}
                  <p style="margin-top: 6px;">
                    {job.description.slice(0, 180)}{job.description.length > 180 ? '…' : ''}
                  </p>
                {/if}
              </div>

              <div class="btn-row" style="flex-shrink: 0;">
                <form
                  method="POST"
                  action="?/updateStatus"
                  style="display: flex; gap: 6px; align-items: center;"
                >
                  <input type="hidden" name="job_id" value={job.id} />
                  <select
                    name="status"
                    aria-label="Update status for {job.title}"
                    value={job.status}
                    style="min-height: 31px; padding: 4px 8px; font-size: 11px; width: auto;"
                    onchange={(e) => e.currentTarget.form?.requestSubmit()}
                  >
                    {#each STATUSES as st}
                      <option value={st}>{st}</option>
                    {/each}
                  </select>
                </form>
                <a class="btn btn-quiet btn-small" href="/jobs/{job.id}">Open</a>
              </div>
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <!-- Side Column: Import URL + Manual / Review Save -->
  <div>
    <section class="panel">
      <div class="panel-header">
        <div>
          <h2 class="panel-title">Import from URL</h2>
          <p class="panel-description">
            Fetches public JobPosting metadata behind SSRF rules for you to review.
          </p>
        </div>
      </div>

      <form
        method="POST"
        action="?/importUrl"
        onsubmit={() => {
          importing = true;
        }}
      >
        <div class="field">
          <label for="import-url">Job posting URL</label>
          <input
            id="import-url"
            name="url"
            type="url"
            required
            value={imported?.source_url ?? (form && 'importUrl' in form ? form.importUrl : '')}
            placeholder="https://company.example/careers/role"
          />
        </div>
        <button class="btn btn-secondary" style="width: 100%;" type="submit" disabled={importing}>
          {importing ? 'Fetching metadata…' : 'Fetch job details'}
        </button>
      </form>
    </section>

    <section class="panel">
      <div class="panel-header">
        <div>
          <h2 class="panel-title">{imported ? 'Review & Save Job' : 'Add Job Manually'}</h2>
          <p class="panel-description">
            Duplicate URLs are detected automatically via canonical URL matching.
          </p>
        </div>
      </div>

      <form
        method="POST"
        action="?/create"
        onsubmit={() => {
          saving = true;
        }}
      >
        <input type="hidden" name="source_type" value={imported ? 'url_import' : 'manual'} />
        {#if imported?.raw_metadata}
          <input type="hidden" name="raw_metadata" value={JSON.stringify(imported.raw_metadata)} />
        {/if}

        <div class="field">
          <label for="create-url">
            <span>Posting URL</span>
            <span class="field-hint">Required</span>
          </label>
          <input
            id="create-url"
            name="source_url"
            type="url"
            required
            value={imported?.source_url ?? ''}
            placeholder="https://…"
          />
        </div>

        <div class="field">
          <label for="create-title">
            <span>Job Title</span>
            <span class="field-hint">Required</span>
          </label>
          <input
            id="create-title"
            name="title"
            required
            maxlength="200"
            value={imported?.title ?? ''}
            placeholder="Backend Engineer"
          />
        </div>

        <div class="grid-2">
          <div class="field">
            <label for="create-company">Company</label>
            <input
              id="create-company"
              name="company"
              maxlength="200"
              value={imported?.company ?? ''}
              placeholder="Acme Corp"
            />
          </div>
          <div class="field">
            <label for="create-location">Location</label>
            <input
              id="create-location"
              name="location"
              maxlength="200"
              value={imported?.location ?? ''}
              placeholder="Jakarta / Remote"
            />
          </div>
        </div>

        <div class="grid-2">
          <div class="field">
            <label for="create-mode">Work mode</label>
            <select id="create-mode" name="work_mode" value={imported?.work_mode ?? 'unknown'}>
              {#each WORK_MODES as wm}
                <option value={wm}>{wm}</option>
              {/each}
            </select>
          </div>
          <div class="field">
            <label for="create-status">Initial status</label>
            <select id="create-status" name="status" value="saved">
              {#each STATUSES as st}
                <option value={st}>{st}</option>
              {/each}
            </select>
          </div>
        </div>

        <div class="field">
          <label for="create-salary">Salary (if stated)</label>
          <input
            id="create-salary"
            name="salary_text"
            maxlength="120"
            value={imported?.salary_text ?? ''}
            placeholder="e.g. USD 120k - 140k"
          />
        </div>

        <div class="field">
          <label for="create-description">Description</label>
          <textarea
            id="create-description"
            name="description"
            maxlength="20000"
            placeholder="Paste requirements and responsibilities for deterministic skill matching…"
            value={imported?.description ?? ''}></textarea>
        </div>

        <button class="btn btn-primary" style="width: 100%;" type="submit" disabled={saving}>
          {saving ? 'Saving…' : 'Save to workspace'}
        </button>
      </form>
    </section>
  </div>
</div>
