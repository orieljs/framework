import { Link, route, useForm, type PageProps } from '@orieljs/inertia-react'
import type { FormEvent } from 'react'
import DeleteUser from '@/components/DeleteUser'
import Field from '@/components/Field'
import Status from '@/components/Status'
import AppLayout from '@/layouts/AppLayout'
import SettingsLayout from '@/layouts/SettingsLayout'

interface ProfileForm {
  name: string
  email: string
}

export default function Profile({ mustVerifyEmail, status, auth }: PageProps<'Settings/Profile'>) {
  const { data, setData, patch, errors, processing, recentlySuccessful } = useForm<ProfileForm>({
    name: auth.user?.name ?? '',
    email: auth.user?.email ?? '',
  })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    patch(route('profile.update'), {
      preserveScroll: true,
    })
  }

  return (
    <AppLayout title="Profile settings">
      <SettingsLayout>
        <section className="card section">
          <div className="grid content-start gap-1">
            <h2 className="section-title">Profile information</h2>
            <p className="description">Update your name and email address</p>
          </div>

          <form className="form" onSubmit={submit}>
            <Field
              id="name"
              label="Name"
              type="text"
              autoComplete="name"
              placeholder="Full name"
              required
              value={data.name}
              onChange={(event) => setData('name', event.target.value)}
              error={errors.name}
            />

            <Field
              id="email"
              label="Email address"
              type="email"
              autoComplete="username"
              placeholder="Email address"
              required
              value={data.email}
              onChange={(event) => setData('email', event.target.value)}
              error={errors.email}
            />

            {mustVerifyEmail && auth.user?.email_verified_at === null && (
              <>
                <p className="text-sm text-body">
                  Your email address is unverified.{' '}
                  <Link href={route('verification.send')} method="post" as="button" className="link">
                    Click here to re-send the verification email.
                  </Link>
                </p>

                <Status message={status === 'verification-link-sent' ? 'A new verification link has been sent to your email address.' : undefined} />
              </>
            )}

            <div className="flex items-center gap-4">
              <button type="submit" className="btn" disabled={processing}>
                Save
              </button>
              <Status message={recentlySuccessful ? 'Saved' : undefined} />
            </div>
          </form>
        </section>

        <DeleteUser />
      </SettingsLayout>
    </AppLayout>
  )
}
