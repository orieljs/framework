<script lang="ts">
  import { route, useForm } from '@orieljs/inertia-svelte'
  import HeadingSmall from '../../components/HeadingSmall.svelte'
  import InputError from '../../components/InputError.svelte'
  import AppLayout from '../../layouts/AppLayout.svelte'
  import SettingsLayout from '../../layouts/SettingsLayout.svelte'

  let currentPasswordInput: HTMLInputElement | undefined = $state()
  let passwordInput: HTMLInputElement | undefined = $state()

  const form = useForm({
    current_password: '',
    password: '',
    password_confirmation: '',
  })

  function updatePassword(event: SubmitEvent) {
    event.preventDefault()
    form.put(route('password.update'), {
      preserveScroll: true,
      onSuccess: () => form.reset(),
      onError: (errors) => {
        if (errors.password) {
          form.reset('password', 'password_confirmation')
          passwordInput?.focus()
        }

        if (errors.current_password) {
          form.reset('current_password')
          currentPasswordInput?.focus()
        }
      },
    })
  }
</script>

<svelte:head>
  <title>Password settings</title>
</svelte:head>

<AppLayout>
  <SettingsLayout>
    <section class="card grid gap-5">
      <HeadingSmall title="Update password" description="Ensure your account is using a long, random password to stay secure" />

      <form class="grid gap-5" onsubmit={updatePassword}>
        <div class="field">
          <label class="label" for="current_password">Current password</label>
          <input
            class="input"
            id="current_password"
            name="current_password"
            type="password"
            autocomplete="current-password"
            placeholder="Current password"
            bind:this={currentPasswordInput}
            bind:value={form.current_password}
          />
          <InputError message={form.errors.current_password} />
        </div>

        <div class="field">
          <label class="label" for="password">New password</label>
          <input
            class="input"
            id="password"
            name="password"
            type="password"
            autocomplete="new-password"
            placeholder="New password"
            bind:this={passwordInput}
            bind:value={form.password}
          />
          <InputError message={form.errors.password} />
        </div>

        <div class="field">
          <label class="label" for="password_confirmation">Confirm password</label>
          <input
            class="input"
            id="password_confirmation"
            name="password_confirmation"
            type="password"
            autocomplete="new-password"
            placeholder="Confirm password"
            bind:value={form.password_confirmation}
          />
          <InputError message={form.errors.password_confirmation} />
        </div>

        <div class="flex items-center gap-5">
          <button type="submit" class="btn" disabled={form.processing}>Save password</button>

          {#if form.recentlySuccessful}
            <p role="status" class="status">Saved</p>
          {/if}
        </div>
      </form>
    </section>
  </SettingsLayout>
</AppLayout>
