import { Head, Link, route, useForm, type PageProps } from '@orieljs/inertia-react'
import type { FormEvent } from 'react'
import Status from '@/components/Status'
import AuthLayout from '@/layouts/AuthLayout'

export default function VerifyEmail({ status }: PageProps<'Auth/VerifyEmail'>) {
  const { post, processing } = useForm({})

  const submit = (event: FormEvent) => {
    event.preventDefault()
    post(route('verification.send'))
  }

  return (
    <AuthLayout title="Verify email" description="Please verify your email address by clicking on the link we just emailed to you.">
      <Head title="Email verification" />

      {status === 'verification-link-sent' && (
        <Status message="A new verification link has been sent to the email address you provided during registration." />
      )}

      <form className="card grid gap-5" onSubmit={submit}>
        <button type="submit" className="btn w-full" disabled={processing}>
          Resend verification email
        </button>
      </form>

      <Link href={route('logout')} method="post" as="button" className="btn btn-secondary mx-auto">
        Log out
      </Link>
    </AuthLayout>
  )
}
