<script lang="ts">
  import { Link, route, useForm } from '@orieljs/inertia-svelte'
  import InputError from '../../components/InputError.svelte'
  import AuthLayout from '../../layouts/AuthLayout.svelte'

  const form = useForm({
    name: '',
    email: '',
    password: '',
    password_confirmation: '',
  })

  function submit(event: SubmitEvent) {
    event.preventDefault()
    form.post(route('register'), {
      onFinish: () => form.reset('password', 'password_confirmation'),
    })
  }
</script>

<svelte:head>
  <title>Register</title>
</svelte:head>

<AuthLayout title="Create an account" description="Enter your details below to create your account">
  <form class="card grid gap-5" onsubmit={submit}>
    <div class="field">
      <label class="label" for="name">Name</label>
      <!-- svelte-ignore a11y_autofocus -->
      <input
        class="input"
        id="name"
        name="name"
        type="text"
        autocomplete="name"
        placeholder="Full name"
        required
        autofocus
        bind:value={form.name}
      />
      <InputError message={form.errors.name} />
    </div>

    <div class="field">
      <label class="label" for="email">Email address</label>
      <input
        class="input"
        id="email"
        name="email"
        type="email"
        autocomplete="email"
        placeholder="email@example.com"
        required
        bind:value={form.email}
      />
      <InputError message={form.errors.email} />
    </div>

    <div class="field">
      <label class="label" for="password">Password</label>
      <input
        class="input"
        id="password"
        name="password"
        type="password"
        autocomplete="new-password"
        placeholder="Password"
        required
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
        required
        bind:value={form.password_confirmation}
      />
      <InputError message={form.errors.password_confirmation} />
    </div>

    <button type="submit" class="btn w-full" disabled={form.processing}>Create account</button>

    <p class="text-center text-dim">Already have an account? <Link class="link" href={route('login')}>Log in</Link></p>
  </form>
</AuthLayout>
