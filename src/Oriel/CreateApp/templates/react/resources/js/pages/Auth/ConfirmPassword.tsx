import { Head, route, useForm } from '@orieljs/inertia-react'
import type { FormEvent } from 'react'
import Field from '@/components/Field'
import AuthLayout from '@/layouts/AuthLayout'

export default function ConfirmPassword() {
  const { data, setData, post, processing, errors, reset } = useForm({ password: '' })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    post(route('password.confirm.store'), {
      onFinish: () => reset('password'),
    })
  }

  return (
    <AuthLayout title="Confirm your password" description="This is a secure area of the application. Please confirm your password before continuing.">
      <Head title="Confirm password" />

      <form className="grid gap-5" onSubmit={submit}>
        <Field
          id="password"
          label="Password"
          type="password"
          autoComplete="current-password"
          placeholder="Password"
          required
          autoFocus
          value={data.password}
          onChange={(event) => setData('password', event.target.value)}
          error={errors.password}
        />

        <button type="submit" className="btn w-full" disabled={processing}>
          Confirm password
        </button>
      </form>
    </AuthLayout>
  )
}
