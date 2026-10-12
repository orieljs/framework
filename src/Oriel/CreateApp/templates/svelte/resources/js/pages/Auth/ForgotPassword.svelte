<script lang="ts">
  import { Link, route, useForm, type PageProps } from '@orieljs/inertia-svelte'
  import AppHead from '@/components/AppHead.svelte'
  import InputError from '@/components/InputError.svelte'
  import AuthLayout from '@/layouts/AuthLayout.svelte'

  let { status }: PageProps<'Auth/ForgotPassword'> = $props()

  const form = useForm({
    email: '',
  })

  function submit(event: SubmitEvent) {
    event.preventDefault()
    form.post(route('password.email'))
  }
</script>

<AppHead title="Forgot password" />

<AuthLayout title="Forgot password" description="Enter your email to receive a password reset link" {status}>
  <form class="grid gap-5" onsubmit={submit}>
    <div class="field">
      <label class="label" for="email">Email address</label>
      <!-- svelte-ignore a11y_autofocus -->
      <input
        class="input"
        id="email"
        name="email"
        type="email"
        autocomplete="email"
        placeholder="email@example.com"
        autofocus
        bind:value={form.email}
        aria-invalid={form.errors.email ? 'true' : undefined}
        aria-describedby={form.errors.email ? 'email-error' : undefined}
      />
      <InputError id="email-error" message={form.errors.email} />
    </div>

    <button type="submit" class="btn w-full" disabled={form.processing}>Email password reset link</button>

    <p class="text-center text-sm text-muted">Or, return to <Link class="link" href={route('login')}>log in</Link></p>
  </form>
</AuthLayout>
