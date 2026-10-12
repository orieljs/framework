<script lang="ts">
  import { route, useForm } from '@orieljs/inertia-svelte'
  import HeadingSmall from '@/components/HeadingSmall.svelte'
  import InputError from '@/components/InputError.svelte'

  // The profile page's last section: deleting the account, confirmed with the current password.
  let passwordInput: HTMLInputElement | undefined = $state()

  const form = useForm({ password: '' })

  function deleteUser(event: SubmitEvent) {
    event.preventDefault()
    form.delete(route('profile.destroy'), {
      preserveScroll: true,
      onError: () => passwordInput?.focus(),
      onFinish: () => form.reset(),
    })
  }
</script>

<section class="card card-danger section">
  <HeadingSmall title="Delete account" description="Delete your account and all of its resources" />

  <form class="form" onsubmit={deleteUser}>
    <p class="text-sm text-body">Please proceed with caution, this cannot be undone.</p>

    <div class="field">
      <label class="label" for="password">Password</label>
      <input
        class="input"
        id="password"
        name="password"
        type="password"
        autocomplete="current-password"
        placeholder="Password"
        bind:this={passwordInput}
        bind:value={form.password}
        aria-invalid={form.errors.password ? 'true' : undefined}
        aria-describedby={form.errors.password ? 'password-error' : undefined}
      />
      <InputError id="password-error" message={form.errors.password} />
    </div>

    <div>
      <button type="submit" class="btn btn-danger" disabled={form.processing}>Delete account</button>
    </div>
  </form>
</section>
