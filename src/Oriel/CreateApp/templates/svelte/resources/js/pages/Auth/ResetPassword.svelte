<script lang="ts">
  import { route, useForm, type PageProps } from '@orieljs/inertia-svelte'
  import AppHead from '@/components/AppHead.svelte'
  import InputError from '@/components/InputError.svelte'
  import AuthLayout from '@/layouts/AuthLayout.svelte'

  let { email, token }: PageProps<'Auth/ResetPassword'> = $props()

  const form = useForm(() => ({
    token,
    email,
    password: '',
    password_confirmation: '',
  }))

  function submit(event: SubmitEvent) {
    event.preventDefault()
    form.post(route('password.store'), {
      onFinish: () => form.reset('password', 'password_confirmation'),
    })
  }
</script>

<AppHead title="Reset password" />

<AuthLayout title="Reset password" description="Please enter your new password below">
  <form class="card grid gap-5" onsubmit={submit}>
    <div class="field">
      <label class="label" for="email">Email</label>
      <input
        class="input"
        id="email"
        name="email"
        type="email"
        autocomplete="email"
        readonly
        bind:value={form.email}
        aria-invalid={form.errors.email ? 'true' : undefined}
        aria-describedby={form.errors.email ? 'email-error' : undefined}
      />
      <InputError id="email-error" message={form.errors.email} />
    </div>

    <div class="field">
      <label class="label" for="password">Password</label>
      <!-- svelte-ignore a11y_autofocus -->
      <input
        class="input"
        id="password"
        name="password"
        type="password"
        autocomplete="new-password"
        placeholder="Password"
        autofocus
        bind:value={form.password}
        aria-invalid={form.errors.password ? 'true' : undefined}
        aria-describedby={form.errors.password ? 'password-error' : undefined}
      />
      <InputError id="password-error" message={form.errors.password} />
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
        aria-invalid={form.errors.password_confirmation ? 'true' : undefined}
        aria-describedby={form.errors.password_confirmation ? 'password_confirmation-error' : undefined}
      />
      <InputError id="password_confirmation-error" message={form.errors.password_confirmation} />
    </div>

    <button type="submit" class="btn w-full" disabled={form.processing}>Reset password</button>
  </form>
</AuthLayout>
