<script lang="ts">
  import { createBrowserClient } from '@supabase/ssr';
  import { goto } from '$app/navigation';
  import { page } from '$app/state';
  import { authErrorMessage, CONFIRM_EMAIL_INFO, signupOutcome } from '../../lib/auth';
  import PasswordInput from '../../lib/components/PasswordInput.svelte';

  let { data } = $props();

  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  const urlMode = page.url.searchParams.get('mode');
  let mode = $state<'signin' | 'signup'>(urlMode === 'signup' ? 'signup' : 'signin');
  let email = $state('');
  let password = $state('');
  let pending = $state(false);
  let googlePending = $state(false);
  let emailError = $state('');
  let resetPending = $state(false);

  const initialError = page.url.searchParams.get('error');
  let errorMessage = $state(
    initialError === 'oauth_failed'
      ? 'Google sign-in was cancelled or failed. Please try again.'
      : initialError
        ? authErrorMessage(initialError)
        : '',
  );
  let infoMessage = $state('');

  const targetPath = $derived(page.url.searchParams.get('redirectTo') || '/dashboard');

  let client: ReturnType<typeof createBrowserClient> | null = null;
  function getClient() {
    client ??= createBrowserClient(data.supabaseUrl, data.supabaseKey);
    return client;
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    errorMessage = '';
    infoMessage = '';
    emailError = '';
    if (!EMAIL_RE.test(email.trim())) {
      emailError = 'Enter a valid email address.';
      return;
    }
    // novalidate is set so this inline check runs; keep the password guard too.
    if (!password || (mode === 'signup' && password.length < 8)) {
      errorMessage =
        mode === 'signin' ? 'Enter your password.' : 'Password must be at least 8 characters.';
      return;
    }
    pending = true;
    try {
      if (mode === 'signin') {
        const { error } = await getClient().auth.signInWithPassword({ email, password });
        if (error) {
          errorMessage = authErrorMessage(error.message);
          return;
        }
        await goto(targetPath, { invalidateAll: true });
      } else {
        const emailRedirectTo = new URL('/auth/callback', window.location.origin).toString();
        const { data: signUpData, error } = await getClient().auth.signUp({
          email,
          password,
          options: { emailRedirectTo },
        });
        if (error) {
          errorMessage = authErrorMessage(error.message);
          return;
        }
        if (signupOutcome(Boolean(signUpData.session)).kind === 'session') {
          await goto(targetPath, { invalidateAll: true });
        } else {
          infoMessage = CONFIRM_EMAIL_INFO;
          mode = 'signin';
        }
      }
    } finally {
      pending = false;
    }
  }

  async function resetPassword() {
    errorMessage = '';
    infoMessage = '';
    emailError = '';
    if (!EMAIL_RE.test(email.trim())) {
      emailError = 'Enter a valid email address.';
      return;
    }
    resetPending = true;
    try {
      const redirectTo = new URL('/auth/callback', window.location.origin);
      redirectTo.searchParams.set('next', '/reset-password');
      await getClient().auth.resetPasswordForEmail(email.trim(), {
        redirectTo: redirectTo.toString(),
      });
    } catch {
      // Deliberately ignored: the confirmation stays neutral either way.
    } finally {
      resetPending = false;
    }
    // Never reveal whether the address has an account.
    infoMessage = 'If that email exists, a reset link is on its way.';
  }

  async function signInWithGoogle() {
    errorMessage = '';
    infoMessage = '';
    googlePending = true;
    try {
      const callbackUrl = new URL('/auth/callback', window.location.origin);
      if (targetPath && targetPath !== '/dashboard') {
        callbackUrl.searchParams.set('next', targetPath);
      }
      const { error } = await getClient().auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: callbackUrl.toString(),
        },
      });
      if (error) {
        errorMessage = authErrorMessage(error.message);
      }
    } catch {
      errorMessage = 'Failed to initialize Google authentication.';
    } finally {
      googlePending = false;
    }
  }
</script>

<svelte:head>
  <title>Sign in — Vanguard</title>
  <meta
    name="description"
    content="Sign in or register for your Vanguard job search workspace account."
  />
</svelte:head>

<div class="auth-wrap">
  <div class="auth-card">
    <h1>{mode === 'signin' ? 'Sign in' : 'Create account'}</h1>
    <p class="lead">Vanguard uses Supabase Auth. Credentials are never stored by this app.</p>

    <button
      type="button"
      class="btn btn-secondary"
      style="width: 100%;"
      onclick={signInWithGoogle}
      disabled={googlePending || pending}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="#4285F4"
          d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
        />
        <path
          fill="#34A853"
          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z"
        />
        <path
          fill="#FBBC05"
          d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 9.99 0 12s.45 3.82 1.25 5.42l4.03-3.15z"
        />
        <path
          fill="#EA4335"
          d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z"
        />
      </svg>
      <span>{googlePending ? 'Connecting…' : 'Continue with Google'}</span>
    </button>

    <div class="divider-label">or</div>

    <div class="auth-switch">
      <button
        type="button"
        aria-pressed={mode === 'signin'}
        onclick={() => {
          mode = 'signin';
          errorMessage = '';
          infoMessage = '';
          emailError = '';
        }}
      >
        Sign in
      </button>
      <button
        type="button"
        aria-pressed={mode === 'signup'}
        onclick={() => {
          mode = 'signup';
          errorMessage = '';
          infoMessage = '';
          emailError = '';
        }}
      >
        Create account
      </button>
    </div>

    <form onsubmit={submit} novalidate>
      {#if errorMessage}
        <p class="form-status error" role="alert">{errorMessage}</p>
      {/if}
      {#if infoMessage}
        <p class="form-status info" role="status">{infoMessage}</p>
      {/if}

      <div class="field">
        <label for="email">Email</label>
        <input
          id="email"
          type="email"
          required
          autocomplete="email"
          bind:value={email}
          oninput={() => (emailError = '')}
          placeholder="name@example.com"
          aria-invalid={emailError ? 'true' : undefined}
          aria-describedby={emailError ? 'email-error' : undefined}
        />
        {#if emailError}
          <p
            id="email-error"
            class="form-status error"
            role="alert"
            style="margin-top: 6px; margin-bottom: 0;"
          >
            {emailError}
          </p>
        {/if}
      </div>

      <div class="field">
        <PasswordInput
          id="password"
          label="Password"
          required={true}
          minlength={8}
          autocomplete={mode === 'signin' ? 'current-password' : 'new-password'}
          bind:value={password}
        />
      </div>

      {#if mode === 'signin'}
        <div style="display: flex; justify-content: flex-end; margin-bottom: 14px;">
          <button
            type="button"
            class="btn btn-quiet btn-small"
            onclick={resetPassword}
            disabled={pending || googlePending || resetPending}
          >
            {resetPending ? 'Sending…' : 'Forgot password?'}
          </button>
        </div>
      {/if}

      <button
        class="btn btn-primary"
        style="width: 100%;"
        type="submit"
        disabled={pending || googlePending}
      >
        {pending ? 'Working…' : mode === 'signin' ? 'Sign in' : 'Create account'}
      </button>
    </form>

    <p class="auth-footnote">
      Your job pipeline and profile stay private to your authenticated account.
    </p>
  </div>
</div>
