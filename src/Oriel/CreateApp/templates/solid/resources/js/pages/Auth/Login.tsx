import { Head, Link, route, useForm, type PageProps } from '@orieljs/inertia-solid'
import { onMount, Show } from 'solid-js'
import InputError from '@/components/InputError'
import AuthLayout from '@/layouts/AuthLayout'

interface LoginForm {
  email: string
  password: string
  remember: boolean
}

export default function Login(props: PageProps<'Auth/Login'>) {
  let emailInput!: HTMLInputElement
  // autofocus applies on a document load only: focus the field after a visit from another page too.
  onMount(() => emailInput.focus())

  const form = useForm<LoginForm>({
    email: '',
    password: '',
    remember: false,
  })

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    form.post(route('login'), {
      onFinish: () => form.reset('password'),
    })
  }

  return (
    <AuthLayout title="Log in to your account" description="Enter your email and password below to log in" status={props.status}>
      <Head title="Log in" />

      <form class="grid gap-5" onSubmit={submit}>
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
            autofocus
            ref={emailInput}
            value={form.data.email}
            onInput={(event) => form.setData('email', event.currentTarget.value)}
            aria-invalid={form.errors.email ? 'true' : undefined}
            aria-describedby={form.errors.email ? 'email-error' : undefined}
          />
          <InputError id="email-error" message={form.errors.email} />
        </div>

        <div class="field">
          <div class="flex items-center">
            <label class="label" for="password">
              Password
            </label>
            <Show when={props.canResetPassword}>
              <Link class="link ml-auto" href={route('password.request')}>
                Forgot password?
              </Link>
            </Show>
          </div>
          <input
            class="input"
            id="password"
            name="password"
            type="password"
            autocomplete="current-password"
            placeholder="Password"
            required
            value={form.data.password}
            onInput={(event) => form.setData('password', event.currentTarget.value)}
            aria-invalid={form.errors.password ? 'true' : undefined}
            aria-describedby={form.errors.password ? 'password-error' : undefined}
          />
          <InputError id="password-error" message={form.errors.password} />
        </div>

        <div class="flex items-center gap-2.5">
          <input
            id="remember"
            name="remember"
            type="checkbox"
            class="checkbox"
            checked={form.data.remember}
            onChange={(event) => form.setData('remember', event.currentTarget.checked)}
          />
          <label class="text-sm text-body" for="remember">
            Remember me
          </label>
        </div>

        <button type="submit" class="btn w-full" disabled={form.processing}>
          Log in
        </button>

        <p class="text-center text-sm text-muted">
          New here?{' '}
          <Link class="link" href={route('register')}>
            Create an account
          </Link>
        </p>
      </form>
    </AuthLayout>
  )
}
