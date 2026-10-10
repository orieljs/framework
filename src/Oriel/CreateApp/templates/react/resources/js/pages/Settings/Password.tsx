import { Head, route, useForm } from '@orieljs/inertia-react'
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
    <AppLayout>
      <Head title="Password settings" />

      <SettingsLayout>
        <section className="card grid gap-5">
          <div className="grid gap-2">
            <h2 className="text-subheading font-semibold">Update password</h2>
            <p className="text-dim">Ensure your account is using a long, random password to stay secure</p>
          </div>

          <form className="grid gap-5" onSubmit={updatePassword}>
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

            <div className="flex items-center gap-5">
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
