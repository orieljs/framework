import { route, useForm } from '@orieljs/inertia-solid'
import HeadingSmall from '@/components/HeadingSmall'
import InputError from '@/components/InputError'
import AppLayout, { PageTitle } from '@/layouts/AppLayout'
import SettingsLayout from '@/layouts/SettingsLayout'

interface PasswordForm {
  current_password: string
  password: string
  password_confirmation: string
}

export default function Password() {
  let passwordInput: HTMLInputElement | undefined
  let currentPasswordInput: HTMLInputElement | undefined

  const form = useForm<PasswordForm>({
    current_password: '',
    password: '',
    password_confirmation: '',
  })

  const updatePassword = (event: SubmitEvent) => {
    event.preventDefault()
    form.put(route('password.update'), {
      preserveScroll: true,
      onSuccess: () => form.reset(),
      onError: (errors) => {
        if (errors.password) {
          form.reset('password', 'password_confirmation')
          passwordInput?.focus()
        }

        if (errors.current_password) {
          form.reset('current_password')
          currentPasswordInput?.focus()
        }
      },
    })
  }

  return (
    <>
      <PageTitle title="Password settings" />

      <section class="card section">
        <HeadingSmall title="Update password" description="Ensure your account is using a long, random password to stay secure" />

        <form class="form" onSubmit={updatePassword}>
          <div class="field">
            <label class="label" for="current_password">
              Current password
            </label>
            <input
              ref={currentPasswordInput}
              class="input"
              id="current_password"
              name="current_password"
              type="password"
              autocomplete="current-password"
              placeholder="Current password"
              value={form.data.current_password}
              onInput={(event) => form.setData('current_password', event.currentTarget.value)}
              aria-invalid={form.errors.current_password ? 'true' : undefined}
              aria-describedby={form.errors.current_password ? 'current_password-error' : undefined}
            />
            <InputError id="current_password-error" message={form.errors.current_password} />
          </div>

          <div class="field">
            <label class="label" for="password">
              New password
            </label>
            <input
              ref={passwordInput}
              class="input"
              id="password"
              name="password"
              type="password"
              autocomplete="new-password"
              placeholder="New password"
              value={form.data.password}
              onInput={(event) => form.setData('password', event.currentTarget.value)}
              aria-invalid={form.errors.password ? 'true' : undefined}
              aria-describedby={form.errors.password ? 'password-error' : undefined}
            />
            <InputError id="password-error" message={form.errors.password} />
          </div>

          <div class="field">
            <label class="label" for="password_confirmation">
              Confirm password
            </label>
            <input
              class="input"
              id="password_confirmation"
              name="password_confirmation"
              type="password"
              autocomplete="new-password"
              placeholder="Confirm password"
              value={form.data.password_confirmation}
              onInput={(event) => form.setData('password_confirmation', event.currentTarget.value)}
              aria-invalid={form.errors.password_confirmation ? 'true' : undefined}
              aria-describedby={form.errors.password_confirmation ? 'password_confirmation-error' : undefined}
            />
            <InputError id="password_confirmation-error" message={form.errors.password_confirmation} />
          </div>

          <div class="flex items-center gap-4">
            <button type="submit" class="btn" disabled={form.processing}>
              Save password
            </button>

            <p role="status" class="status">
              {form.recentlySuccessful ? 'Saved' : ''}
            </p>
          </div>
        </form>
      </section>
    </>
  )
}

Password.layout = [AppLayout, SettingsLayout]
