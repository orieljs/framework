import { route, useForm } from '@orieljs/inertia-react'
import { useRef, type FormEvent } from 'react'
import Field from '@/components/Field'
import Status from '@/components/Status'
import AppLayout from '@/layouts/AppLayout'
import SettingsLayout from '@/layouts/SettingsLayout'

interface PasswordForm {
  current_password: string
  password: string
  password_confirmation: string
}

export default function Password() {
  const passwordInput = useRef<HTMLInputElement>(null)
  const currentPasswordInput = useRef<HTMLInputElement>(null)

  const { data, setData, errors, put, reset, processing, recentlySuccessful } = useForm<PasswordForm>({
    current_password: '',
    password: '',
    password_confirmation: '',
  })

  const updatePassword = (event: FormEvent) => {
    event.preventDefault()
    put(route('password.update'), {
      preserveScroll: true,
      onSuccess: () => reset(),
      onError: (errors) => {
        if (errors.password) {
          reset('password', 'password_confirmation')
          passwordInput.current?.focus()
        }

        if (errors.current_password) {
          reset('current_password')
          currentPasswordInput.current?.focus()
        }
      },
    })
  }

  return (
    <AppLayout title="Password settings">
      <SettingsLayout>
        <section className="card section">
          <div className="grid content-start gap-1">
            <h2 className="section-title">Update password</h2>
            <p className="description">Ensure your account is using a long, random password to stay secure</p>
          </div>

          <form className="form" onSubmit={updatePassword}>
            <Field
              ref={currentPasswordInput}
              id="current_password"
              label="Current password"
              type="password"
              autoComplete="current-password"
              placeholder="Current password"
              value={data.current_password}
              onChange={(event) => setData('current_password', event.target.value)}
              error={errors.current_password}
            />

            <Field
              ref={passwordInput}
              id="password"
              label="New password"
              type="password"
              autoComplete="new-password"
              placeholder="New password"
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

            <div className="flex items-center gap-4">
              <button type="submit" className="btn" disabled={processing}>
                Save password
              </button>
              <Status message={recentlySuccessful ? 'Saved' : undefined} />
            </div>
          </form>
        </section>
      </SettingsLayout>
    </AppLayout>
  )
}
