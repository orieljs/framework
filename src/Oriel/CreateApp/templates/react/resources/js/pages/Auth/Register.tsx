import { Head, route, useForm } from '@orieljs/inertia-react'
import type { FormEvent } from 'react'
import Field from '@/components/Field'
import TextLink from '@/components/TextLink'
import AuthLayout from '@/layouts/AuthLayout'

interface RegisterForm {
  name: string
  email: string
  password: string
  password_confirmation: string
}

export default function Register() {
  const { data, setData, post, processing, errors, reset } = useForm<RegisterForm>({
    name: '',
    email: '',
    password: '',
    password_confirmation: '',
  })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    post(route('register'), {
      onFinish: () => reset('password', 'password_confirmation'),
    })
  }

  return (
    <AuthLayout title="Create an account" description="Enter your details below to create your account">
      <Head title="Register" />

      <form className="card grid gap-5" onSubmit={submit}>
        <Field
          id="name"
          label="Name"
          type="text"
          autoComplete="name"
          placeholder="Full name"
          required
          autoFocus
          disabled={processing}
          value={data.name}
          onChange={(event) => setData('name', event.target.value)}
          error={errors.name}
        />

        <Field
          id="email"
          label="Email address"
          type="email"
          autoComplete="email"
          placeholder="email@example.com"
          required
          disabled={processing}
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
          required
          disabled={processing}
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
          required
          disabled={processing}
          value={data.password_confirmation}
          onChange={(event) => setData('password_confirmation', event.target.value)}
          error={errors.password_confirmation}
        />

        <button type="submit" className="btn w-full" disabled={processing}>
          Create account
        </button>

        <p className="text-center text-dim">
          Already have an account? <TextLink href={route('login')}>Log in</TextLink>
        </p>
      </form>
    </AuthLayout>
  )
}
