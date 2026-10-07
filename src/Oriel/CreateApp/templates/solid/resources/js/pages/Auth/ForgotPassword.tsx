import { Head, Link, route, useForm, type PageProps } from '@orieljs/inertia-solid'
import { Show } from 'solid-js'
import InputError from '../../components/InputError'
import AuthLayout from '../../layouts/AuthLayout'

export default function ForgotPassword(props: PageProps<'Auth/ForgotPassword'>) {
  const form = useForm<{ email: string }>({
    email: '',
  })

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    form.post(route('password.email'))
  }

  return (
    <AuthLayout title="Forgot password" description="Enter your email to receive a password reset link">
      <Head title="Forgot password" />

      <Show when={props.status}>
        <p role="status" class="status">
          {props.status}
        </p>
      </Show>

      <form class="card grid gap-5" onSubmit={submit}>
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
            autofocus
            value={form.data.email}
            onInput={(event) => form.setData('email', event.currentTarget.value)}
          />
          <InputError message={form.errors.email} />
        </div>

        <button type="submit" class="btn w-full" disabled={form.processing}>
          Email password reset link
        </button>

        <p class="text-center text-dim">
          Or, return to{' '}
          <Link class="link" href={route('login')}>
            log in
          </Link>
        </p>
      </form>
    </AuthLayout>
  )
}
