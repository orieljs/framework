<script lang="ts">
  import { Link, route, useForm } from '@orieljs/inertia-svelte'
  import AppHead from '@/components/AppHead.svelte'
  import InputError from '@/components/InputError.svelte'
  import AuthLayout from '@/layouts/AuthLayout.svelte'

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

<AppHead title="Register" />

<AuthLayout title="Create an account" description="Enter your details below to create your account">
  <form class="grid gap-5" onsubmit={submit}>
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
        disabled={form.processing}
        bind:value={form.name}
        aria-invalid={form.errors.name ? 'true' : undefined}
        aria-describedby={form.errors.name ? 'name-error' : undefined}
      />
      <InputError id="name-error" message={form.errors.name} />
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
        disabled={form.processing}
        bind:value={form.email}
        aria-invalid={form.errors.email ? 'true' : undefined}
        aria-describedby={form.errors.email ? 'email-error' : undefined}
      />
      <InputError id="email-error" message={form.errors.email} />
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
        disabled={form.processing}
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
        required
        disabled={form.processing}
        bind:value={form.password_confirmation}
        aria-invalid={form.errors.password_confirmation ? 'true' : undefined}
        aria-describedby={form.errors.password_confirmation ? 'password_confirmation-error' : undefined}
      />
      <InputError id="password_confirmation-error" message={form.errors.password_confirmation} />
    </div>

    <button type="submit" class="btn w-full" disabled={form.processing}>Create account</button>

    <p class="text-center text-sm text-muted">Already registered? <Link class="link" href={route('login')}>Log in</Link></p>
  </form>
</AuthLayout>
