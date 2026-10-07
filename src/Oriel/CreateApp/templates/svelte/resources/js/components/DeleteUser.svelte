<script lang="ts">
  import { route, useForm } from '@orieljs/inertia-svelte'
  import HeadingSmall from './HeadingSmall.svelte'
  import InputError from './InputError.svelte'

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

<section class="card grid gap-5">
  <HeadingSmall title="Delete account" description="Delete your account and all of its resources" />

  <form class="grid gap-5" onsubmit={deleteUser}>
    <p class="text-ash">Please proceed with caution, this cannot be undone.</p>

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
      />
      <InputError message={form.errors.password} />
    </div>

    <button type="submit" class="btn btn-danger" disabled={form.processing}>Delete account</button>
  </form>
</section>
