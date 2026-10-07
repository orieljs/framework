import { Head, Link, route, useForm } from '@orieljs/inertia-solid'
import InputError from '../../components/InputError'
import AuthLayout from '../../layouts/AuthLayout'

interface RegisterForm {
  name: string
  email: string
  password: string
  password_confirmation: string
}

export default function Register() {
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

      <form class="card grid gap-5" onSubmit={submit}>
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
            autofocus
            value={form.data.name}
            onInput={(event) => form.setData('name', event.currentTarget.value)}
          />
          <InputError message={form.errors.name} />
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
            value={form.data.email}
            onInput={(event) => form.setData('email', event.currentTarget.value)}
          />
          <InputError message={form.errors.email} />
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
            value={form.data.password}
            onInput={(event) => form.setData('password', event.currentTarget.value)}
          />
          <InputError message={form.errors.password} />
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
            value={form.data.password_confirmation}
            onInput={(event) => form.setData('password_confirmation', event.currentTarget.value)}
          />
          <InputError message={form.errors.password_confirmation} />
        </div>

        <button type="submit" class="btn w-full" disabled={form.processing}>
          Create account
        </button>

        <p class="text-center text-dim">
          Already have an account?{' '}
          <Link class="link" href={route('login')}>
            Log in
          </Link>
        </p>
      </form>
    </AuthLayout>
  )
}
