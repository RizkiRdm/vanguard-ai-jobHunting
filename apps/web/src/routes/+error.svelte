<script lang="ts">
  import { page } from '$app/state';
</script>

<section class="panel" style="max-width: 560px; margin: 32px auto;">
  <div class="panel-header">
    <div>
      <h1 class="panel-title">Something went wrong</h1>
      <p class="panel-description">An unexpected error occurred while loading this page.</p>
    </div>
  </div>
  <p class="form-status error" role="alert">{page.error?.message ?? 'Unexpected error.'}</p>
  <div class="btn-row">
    <a class="btn btn-secondary btn-small" href="/dashboard">Back to workspace</a>
    <a class="btn btn-quiet btn-small" href="/">Home</a>
  </div>
</section>
