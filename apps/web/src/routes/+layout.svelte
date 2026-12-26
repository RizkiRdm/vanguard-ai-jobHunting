<script lang="ts">
  import '../app.css';
  import { onMount } from 'svelte';
  import { page } from '$app/state';

  let { data, children } = $props();

  const isLogin = $derived(page.url.pathname === '/login');

  // E2E specs wait on this so clicks never race hydration.
  onMount(() => {
    document.documentElement.dataset.hydrated = 'true';
  });
</script>

<svelte:head>
  <meta
    name="description"
    content="Privacy-conscious job search workspace with transparent matching rules and a user-controlled application pipeline."
  />
</svelte:head>

<header class="app-header">
  <div class="header-inner">
    <div style="display: flex; align-items: center; gap: 12px;">
      <a class="brand" href={data.user ? '/dashboard' : '/'}>
        <span class="brand-mark">V</span>
        <span>
          <span class="brand-name">Vanguard</span>
          <span class="brand-note">Deterministic job search workspace</span>
        </span>
      </a>
    </div>

    {#if !isLogin}
      <nav class="app-nav" aria-label="Primary navigation">
        {#if data.user}
          <a
            class="nav-link"
            href="/dashboard"
            aria-current={page.url.pathname.startsWith('/dashboard') ||
            page.url.pathname.startsWith('/jobs')
              ? 'page'
              : undefined}
          >
            Workspace
          </a>
          <a
            class="nav-link"
            href="/profile"
            aria-current={page.url.pathname.startsWith('/profile') ? 'page' : undefined}
          >
            Profile
          </a>
          <form method="POST" action="/logout">
            <button class="btn btn-quiet btn-small" type="submit">Sign out</button>
          </form>
        {:else}
          <a class="nav-link" href="/login">Sign in</a>
          <a class="btn btn-primary btn-small" href="/login?mode=signup">Get started</a>
        {/if}
      </nav>
    {/if}
  </div>
</header>

<main>
  {@render children()}
</main>
