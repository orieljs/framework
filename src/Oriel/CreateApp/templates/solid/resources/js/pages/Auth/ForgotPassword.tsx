import { Head, Link, route, useForm, type PageProps } from '@orieljs/inertia-solid'
import { onMount } from 'solid-js'
import InputError from '@/components/InputError'
import AuthLayout from '@/layouts/AuthLayout'

export default function ForgotPassword(props: PageProps<'Auth/ForgotPassword'>) {
  let emailInput!: HTMLInputElement
  // autofocus applies on a document load only: focus the field after a visit from another page too.
  onMount(() => emailInput.focus())

  const form = useForm<{ email: string }>({
    email: '',
  })

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    form.post(route('password.email'))
  }

  return (
    <AuthLayout title="Forgot password" description="Enter your email to receive a password reset link" status={props.status}>
      <Head title="Forgot password" />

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
            autofocus
            ref={emailInput}
            value={form.data.email}
            onInput={(event) => form.setData('email', event.currentTarget.value)}
            aria-invalid={form.errors.email ? 'true' : undefined}
            aria-describedby={form.errors.email ? 'email-error' : undefined}
          />
          <InputError id="email-error" message={form.errors.email} />
        </div>

        <button type="submit" class="btn w-full" disabled={form.processing}>
          Email password reset link
        </button>

        <p class="text-center text-sm text-muted">
          Or, return to{' '}
          <Link class="link" href={route('login')}>
            log in
          </Link>
        </p>
      </form>
    </AuthLayout>
  )
}
