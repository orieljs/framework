import { Head, route, useForm, type PageProps } from '@orieljs/inertia-react'
import type { FormEvent } from 'react'
import Field from '@/components/Field'
import Status from '@/components/Status'
import TextLink from '@/components/TextLink'
import AuthLayout from '@/layouts/AuthLayout'

export default function ForgotPassword({ status }: PageProps<'Auth/ForgotPassword'>) {
  const { data, setData, post, processing, errors } = useForm<{ email: string }>({
    email: '',
  })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    post(route('password.email'))
  }

  return (
    <AuthLayout title="Forgot password" description="Enter your email to receive a password reset link">
      <Head title="Forgot password" />

      <Status message={status} />

      <form className="card grid gap-5" onSubmit={submit}>
        <Field
          id="email"
          label="Email address"
          type="email"
          autoComplete="email"
          placeholder="email@example.com"
          autoFocus
          value={data.email}
          onChange={(event) => setData('email', event.target.value)}
          error={errors.email}
        />

        <button type="submit" className="btn w-full" disabled={processing}>
          Email password reset link
        </button>

        <p className="text-center text-dim">
          Or, return to <TextLink href={route('login')}>log in</TextLink>
        </p>
      </form>
    </AuthLayout>
  )
}
