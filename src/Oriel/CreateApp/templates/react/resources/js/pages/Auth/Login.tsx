import { Head, route, useForm, type PageProps } from '@orieljs/inertia-react'
import type { FormEvent } from 'react'
import Field from '@/components/Field'
import TextLink from '@/components/TextLink'
import AuthLayout from '@/layouts/AuthLayout'

interface LoginForm {
  email: string
  password: string
  remember: boolean
}

export default function Login({ status, canResetPassword }: PageProps<'Auth/Login'>) {
  const { data, setData, post, processing, errors, reset } = useForm<LoginForm>({
    email: '',
    password: '',
    remember: false,
  })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    post(route('login'), {
      onFinish: () => reset('password'),
    })
  }

  return (
    <AuthLayout title="Log in to your account" description="Enter your email and password below to log in" status={status}>
      <Head title="Log in" />

      <form className="grid gap-5" onSubmit={submit}>
        <Field
          id="email"
          label="Email address"
          type="email"
          autoComplete="email"
          placeholder="email@example.com"
          required
          autoFocus
          value={data.email}
          onChange={(event) => setData('email', event.target.value)}
          error={errors.email}
        />

        <Field
          id="password"
          label="Password"
          aside={
            canResetPassword ? (
              <TextLink href={route('password.request')} className="ml-auto">
                Forgot password?
              </TextLink>
            ) : null
          }
          type="password"
          autoComplete="current-password"
          placeholder="Password"
          required
          value={data.password}
          onChange={(event) => setData('password', event.target.value)}
          error={errors.password}
        />

        <div className="flex items-center gap-2.5">
          <input
            id="remember"
            name="remember"
            type="checkbox"
            className="checkbox"
            checked={data.remember}
            onChange={(event) => setData('remember', event.target.checked)}
          />
          <label className="text-sm text-body" htmlFor="remember">
            Remember me
          </label>
        </div>

        <button type="submit" className="btn w-full" disabled={processing}>
          Log in
        </button>

        <p className="text-center text-sm text-muted">
          New here? <TextLink href={route('register')}>Create an account</TextLink>
        </p>
      </form>
    </AuthLayout>
  )
}
