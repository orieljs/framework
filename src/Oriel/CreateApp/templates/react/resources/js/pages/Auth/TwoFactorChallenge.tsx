import { Head, route, useForm, usePage } from '@orieljs/inertia-react'
import { useState, type FormEvent } from 'react'
import Field from '@/components/Field'
import AuthLayout from '@/layouts/AuthLayout'

interface ChallengeForm {
  code: string
  recovery_code: string
}

export default function TwoFactorChallenge() {
  const { errors: pageErrors } = usePage().props
  // A wrong recovery code comes back to the recovery code field.
  const [recovery, setRecovery] = useState(() => pageErrors.recovery_code !== undefined)
  const { data, setData, post, processing, errors, reset, clearErrors } = useForm<ChallengeForm>({ code: '', recovery_code: '' })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    post(route('two-factor.login.store'), {
      onFinish: () => reset(),
    })
  }

  const toggle = () => {
    setRecovery(!recovery)
    clearErrors()
    reset()
  }

  return (
    <AuthLayout
      title={recovery ? 'Recovery code' : 'Authentication code'}
      description={
        recovery
          ? 'Please confirm access to your account by entering one of your emergency recovery codes.'
          : 'Enter the authentication code provided by your authenticator application.'
      }
    >
      <Head title="Two-factor authentication" />

      <form className="grid gap-5" onSubmit={submit}>
        {recovery ? (
          <Field
            key="recovery_code"
            id="recovery_code"
            label="Recovery code"
            autoComplete="off"
            required
            autoFocus
            value={data.recovery_code}
            onChange={(event) => setData('recovery_code', event.target.value)}
            error={errors.recovery_code}
          />
        ) : (
          <Field
            key="code"
            id="code"
            label="Code"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            autoFocus
            value={data.code}
            onChange={(event) => setData('code', event.target.value)}
            error={errors.code}
          />
        )}

        <button type="submit" className="btn w-full" disabled={processing}>
          Continue
        </button>

        <button type="button" className="btn btn-ghost mx-auto" onClick={toggle}>
          {recovery ? 'Use an authentication code' : 'Use a recovery code'}
        </button>
      </form>
    </AuthLayout>
  )
}
