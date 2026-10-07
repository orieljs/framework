import { Head, route, useForm, type PageProps } from '@orieljs/inertia-react'
import type { FormEvent } from 'react'
import Field from '@/components/Field'
import AuthLayout from '@/layouts/AuthLayout'

interface ResetPasswordForm {
  token: string
  email: string
  password: string
  password_confirmation: string
}

export default function ResetPassword({ token, email }: PageProps<'Auth/ResetPassword'>) {
  const { data, setData, post, processing, errors, reset } = useForm<ResetPasswordForm>({
    token,
    email,
    password: '',
    password_confirmation: '',
  })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    post(route('password.store'), {
      onFinish: () => reset('password', 'password_confirmation'),
    })
  }

  return (
    <AuthLayout title="Reset password" description="Please enter your new password below">
      <Head title="Reset password" />

      <form className="card grid gap-5" onSubmit={submit}>
        <Field
          id="email"
          label="Email"
          type="email"
          autoComplete="email"
          readOnly
          value={data.email}
          onChange={(event) => setData('email', event.target.value)}
          error={errors.email}
        />

        <Field
          id="password"
          label="Password"
          type="password"
          autoComplete="new-password"
          placeholder="Password"
          autoFocus
          value={data.password}
          onChange={(event) => setData('password', event.target.value)}
          error={errors.password}
        />

        <Field
          id="password_confirmation"
          label="Confirm password"
          type="password"
          autoComplete="new-password"
          placeholder="Confirm password"
          value={data.password_confirmation}
          onChange={(event) => setData('password_confirmation', event.target.value)}
          error={errors.password_confirmation}
        />

        <button type="submit" className="btn w-full" disabled={processing}>
          Reset password
        </button>
      </form>
    </AuthLayout>
  )
}
