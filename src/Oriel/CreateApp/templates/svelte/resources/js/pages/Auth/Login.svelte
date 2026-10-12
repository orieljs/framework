<script lang="ts">
  import { Link, route, useForm, type PageProps } from '@orieljs/inertia-svelte'
  import AppHead from '@/components/AppHead.svelte'
  import InputError from '@/components/InputError.svelte'
  import AuthLayout from '@/layouts/AuthLayout.svelte'

  let { status, canResetPassword }: PageProps<'Auth/Login'> = $props()

  const form = useForm({
    email: '',
    password: '',
    remember: false,
  })

  function submit(event: SubmitEvent) {
    event.preventDefault()
    form.post(route('login'), {
      onFinish: () => form.reset('password'),
    })
  }
</script>

<AppHead title="Log in" />

<AuthLayout title="Log in to your account" description="Enter your email and password below to log in" {status}>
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
        required
        autofocus
        bind:value={form.email}
        aria-invalid={form.errors.email ? 'true' : undefined}
        aria-describedby={form.errors.email ? 'email-error' : undefined}
      />
      <InputError id="email-error" message={form.errors.email} />
    </div>

    <div class="field">
      <div class="flex items-center">
        <label class="label" for="password">Password</label>
        {#if canResetPassword}
          <Link class="link ml-auto" href={route('password.request')}>Forgot password?</Link>
        {/if}
      </div>
      <input
        class="input"
        id="password"
        name="password"
        type="password"
        autocomplete="current-password"
        placeholder="Password"
        required
        bind:value={form.password}
        aria-invalid={form.errors.password ? 'true' : undefined}
        aria-describedby={form.errors.password ? 'password-error' : undefined}
      />
      <InputError id="password-error" message={form.errors.password} />
    </div>

    <div class="flex items-center gap-2.5">
      <input id="remember" name="remember" type="checkbox" class="checkbox" bind:checked={form.remember} />
      <label class="text-sm text-body" for="remember">Remember me</label>
    </div>

    <button type="submit" class="btn w-full" disabled={form.processing}>Log in</button>

    <p class="text-center text-sm text-muted">New here? <Link class="link" href={route('register')}>Create an account</Link></p>
  </form>
</AuthLayout>
