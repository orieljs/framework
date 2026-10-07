import { Head, Link, route, useForm, type PageProps } from '@orieljs/inertia-solid'
import { Show } from 'solid-js'
import AuthLayout from '../../layouts/AuthLayout'

export default function VerifyEmail(props: PageProps<'Auth/VerifyEmail'>) {
  const form = useForm({})

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    form.post(route('verification.send'))
  }

  return (
    <AuthLayout title="Verify email" description="Please verify your email address by clicking on the link we just emailed to you.">
      <Head title="Email verification" />

      <Show when={props.status === 'verification-link-sent'}>
        <p role="status" class="status">
          A new verification link has been sent to the email address you provided during registration.
        </p>
      </Show>

      <form class="card grid gap-5" onSubmit={submit}>
        <button type="submit" class="btn w-full" disabled={form.processing}>
          Resend verification email
        </button>
      </form>

      <Link href={route('logout')} method="post" as="button" class="btn btn-secondary mx-auto">
        Log out
      </Link>
    </AuthLayout>
  )
}
