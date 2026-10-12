import { Head, Link, route, useForm } from '@orieljs/inertia-solid'
import { onMount } from 'solid-js'
import InputError from '@/components/InputError'
import AuthLayout from '@/layouts/AuthLayout'

interface RegisterForm {
  name: string
  email: string
  password: string
  password_confirmation: string
}

export default function Register() {
  let nameInput!: HTMLInputElement
  // autofocus applies on a document load only: focus the field after a visit from another page too.
  onMount(() => nameInput.focus())

  const form = useForm<RegisterForm>({
    name: '',
    email: '',
    password: '',
    password_confirmation: '',
  })

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    form.post(route('register'), {
      onFinish: () => form.reset('password', 'password_confirmation'),
    })
  }

  return (
    <AuthLayout title="Create an account" description="Enter your details below to create your account">
      <Head title="Register" />

      <form class="grid gap-5" onSubmit={submit}>
        <div class="field">
          <label class="label" for="name">
            Name
          </label>
          <input
            class="input"
            id="name"
            name="name"
            type="text"
            autocomplete="name"
            placeholder="Full name"
            required
            disabled={form.processing}
            autofocus
            ref={nameInput}
            value={form.data.name}
            onInput={(event) => form.setData('name', event.currentTarget.value)}
            aria-invalid={form.errors.name ? 'true' : undefined}
            aria-describedby={form.errors.name ? 'name-error' : undefined}
          />
          <InputError id="name-error" message={form.errors.name} />
        </div>

        <div class="field">
          <label class="label" for="email">
            Email address
          </label>
          <input
            class="input"
            id="email"
            name="email"
            type="email"
            autocomplete="email"
            placeholder="email@example.com"
            required
            disabled={form.processing}
            value={form.data.email}
            onInput={(event) => form.setData('email', event.currentTarget.value)}
            aria-invalid={form.errors.email ? 'true' : undefined}
            aria-describedby={form.errors.email ? 'email-error' : undefined}
          />
          <InputError id="email-error" message={form.errors.email} />
        </div>

        <div class="field">
          <label class="label" for="password">
            Password
          </label>
          <input
            class="input"
            id="password"
            name="password"
            type="password"
            autocomplete="new-password"
            placeholder="Password"
            required
            disabled={form.processing}
            value={form.data.password}
            onInput={(event) => form.setData('password', event.currentTarget.value)}
            aria-invalid={form.errors.password ? 'true' : undefined}
            aria-describedby={form.errors.password ? 'password-error' : undefined}
          />
          <InputError id="password-error" message={form.errors.password} />
        </div>

        <div class="field">
          <label class="label" for="password_confirmation">
            Confirm password
          </label>
          <input
            class="input"
            id="password_confirmation"
            name="password_confirmation"
            type="password"
            autocomplete="new-password"
            placeholder="Confirm password"
            required
            disabled={form.processing}
            value={form.data.password_confirmation}
            onInput={(event) => form.setData('password_confirmation', event.currentTarget.value)}
            aria-invalid={form.errors.password_confirmation ? 'true' : undefined}
            aria-describedby={form.errors.password_confirmation ? 'password_confirmation-error' : undefined}
          />
          <InputError id="password_confirmation-error" message={form.errors.password_confirmation} />
        </div>

        <button type="submit" class="btn w-full" disabled={form.processing}>
          Create account
        </button>

        <p class="text-center text-sm text-muted">
          Already registered?{' '}
          <Link class="link" href={route('login')}>
            Log in
          </Link>
        </p>
      </form>
    </AuthLayout>
  )
}
