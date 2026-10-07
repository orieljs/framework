<script lang="ts">
  import { Link, route, useForm, type PageProps } from '@orieljs/inertia-svelte'
  import InputError from '../../components/InputError.svelte'
  import AuthLayout from '../../layouts/AuthLayout.svelte'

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

<svelte:head>
  <title>Log in</title>
</svelte:head>

<AuthLayout title="Log in to your account" description="Enter your email and password below to log in">
  {#if status}
    <p role="status" class="status">{status}</p>
  {/if}

  <form class="card grid gap-5" onsubmit={submit}>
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
      />
      <InputError message={form.errors.email} />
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
      />
      <InputError message={form.errors.password} />
    </div>

    <div class="flex items-center gap-3">
      <input id="remember" name="remember" type="checkbox" class="accent-glow-violet" bind:checked={form.remember} />
      <label class="label" for="remember">Remember me</label>
    </div>

    <button type="submit" class="btn w-full" disabled={form.processing}>Log in</button>

    <p class="text-center text-dim">Don't have an account? <Link class="link" href={route('register')}>Sign up</Link></p>
  </form>
</AuthLayout>
