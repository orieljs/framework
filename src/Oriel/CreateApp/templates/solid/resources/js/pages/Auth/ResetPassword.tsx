import { Head, route, useForm, type PageProps } from '@orieljs/inertia-solid'
import { onMount } from 'solid-js'
import InputError from '@/components/InputError'
import AuthLayout from '@/layouts/AuthLayout'

interface ResetPasswordForm {
  token: string
  email: string
  password: string
  password_confirmation: string
}

export default function ResetPassword(props: PageProps<'Auth/ResetPassword'>) {
  let passwordInput!: HTMLInputElement
  // autofocus applies on a document load only: focus the field after a visit from another page too.
  onMount(() => passwordInput.focus())

  const form = useForm<ResetPasswordForm>({
    token: props.token,
    email: props.email,
    password: '',
    password_confirmation: '',
  })

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    form.post(route('password.store'), {
      onFinish: () => form.reset('password', 'password_confirmation'),
    })
  }

  return (
    <AuthLayout title="Reset password" description="Please enter your new password below">
      <Head title="Reset password" />

      <form class="card grid gap-5" onSubmit={submit}>
        <div class="field">
          <label class="label" for="email">
            Email
          </label>
          <input
            class="input"
            id="email"
            name="email"
            type="email"
            autocomplete="email"
            readonly
            value={form.data.email}
            onInput={(event) => form.setData('email', event.currentTarget.value)}
            aria-invalid={form.errors.email ? 'true' : undefined}
            aria-describedby={form.errors.email ? 'email-error' : undefined}
          />
          <InputError id="email-error" message={form.errors.email} />
        </div>

        <div class="field">
          <label class="label" for="password">
            Password
          </label>
          <input
            class="input"
            id="password"
            name="password"
            type="password"
            autocomplete="new-password"
            placeholder="Password"
            autofocus
            ref={passwordInput}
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

        <button type="submit" class="btn w-full" disabled={form.processing}>
          Reset password
        </button>
      </form>
    </AuthLayout>
  )
}
