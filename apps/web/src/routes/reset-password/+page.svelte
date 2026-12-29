<script lang="ts">
  import { createBrowserClient } from '@supabase/ssr';
  import { authErrorMessage } from '../../lib/auth';
  import PasswordInput from '../../lib/components/PasswordInput.svelte';

  let { data } = $props();

  let password = $state('');
  let confirmPassword = $state('');
  let pending = $state(false);
  let errorMessage = $state('');
  let done = $state(false);

  let client: ReturnType<typeof createBrowserClient> | null = null;
  function getClient() {
    client ??= createBrowserClient(data.supabaseUrl, data.supabaseKey);
    return client;
  }

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    errorMessage = '';
    if (password.length < 8) {
      errorMessage = 'Password must be at least 8 characters.';
      return;
    }
    if (password !== confirmPassword) {
      errorMessage = 'Passwords do not match.';
      return;
    }
    pending = true;
    try {
      const { error } = await getClient().auth.updateUser({ password });
      if (error) {
        errorMessage = authErrorMessage(error.message);
        return;
      }
      done = true;
    } catch {
      errorMessage = 'Could not update your password. Please request a new reset link.';
    } finally {
      pending = false;
    }
  }
</script>

<svelte:head>
  <title>Reset password — Vanguard</title>
  <meta name="description" content="Choose a new password for your Vanguard account." />
</svelte:head>

<div class="auth-wrap">
  <div class="auth-card">
    <h1>Reset password</h1>
    <p class="lead">Choose a new password for your Vanguard account.</p>

    {#if done}
      <p class="form-status success" role="status">Password updated.</p>
      <a class="btn btn-primary" style="width: 100%;" href="/dashboard">Continue to workspace</a>
    {:else}
      <form onsubmit={submit} novalidate>
        {#if errorMessage}
          <p class="form-status error" role="alert">{errorMessage}</p>
        {/if}

        <div class="field">
          <PasswordInput
            id="new-password"
            label="New password"
            name="password"
            required={true}
            minlength={8}
            autocomplete="new-password"
            bind:value={password}
          />
        </div>

        <div class="field">
          <PasswordInput
            id="confirm-password"
            label="Confirm new password"
            name="confirm_password"
            required={true}
            minlength={8}
            autocomplete="new-password"
            bind:value={confirmPassword}
          />
        </div>

        <button class="btn btn-primary" style="width: 100%;" type="submit" disabled={pending}>
          {pending ? 'Updating…' : 'Update password'}
        </button>
      </form>
    {/if}
  </div>
</div>
