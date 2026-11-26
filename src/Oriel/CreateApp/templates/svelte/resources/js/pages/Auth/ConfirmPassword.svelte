<script lang="ts">
  import { route, useForm } from '@orieljs/inertia-svelte'
  import AppHead from '@/components/AppHead.svelte'
  import InputError from '@/components/InputError.svelte'
  import AuthLayout from '@/layouts/AuthLayout.svelte'

  const form = useForm({ password: '' })

  function submit(event: SubmitEvent) {
    event.preventDefault()
    form.post(route('password.confirm.store'), {
      onFinish: () => form.reset('password'),
    })
  }
</script>

<AppHead title="Confirm password" />

<AuthLayout title="Confirm your password" description="This is a secure area of the application. Please confirm your password before continuing.">
  <form class="grid gap-5" onsubmit={submit}>
    <div class="field">
      <label class="label" for="password">Password</label>
      <!-- svelte-ignore a11y_autofocus -->
      <input
        class="input"
        id="password"
        name="password"
        type="password"
        autocomplete="current-password"
        placeholder="Password"
        required
        autofocus
        bind:value={form.password}
        aria-invalid={form.errors.password ? 'true' : undefined}
        aria-describedby={form.errors.password ? 'password-error' : undefined}
      />
      <InputError id="password-error" message={form.errors.password} />
    </div>

    <button type="submit" class="btn w-full" disabled={form.processing}>Confirm password</button>
  </form>
</AuthLayout>
