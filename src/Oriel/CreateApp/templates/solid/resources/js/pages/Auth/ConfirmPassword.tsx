import { Head, route, useForm } from '@orieljs/inertia-solid'
import { onMount } from 'solid-js'
import InputError from '@/components/InputError'
import AuthLayout from '@/layouts/AuthLayout'

export default function ConfirmPassword() {
  let passwordInput!: HTMLInputElement
  // autofocus applies on a document load only: focus the field after a visit from another page too.
  onMount(() => passwordInput.focus())

  const form = useForm({ password: '' })

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    form.post(route('password.confirm.store'), {
      onFinish: () => form.reset('password'),
    })
  }

  return (
    <AuthLayout title="Confirm your password" description="This is a secure area of the application. Please confirm your password before continuing.">
      <Head title="Confirm password" />

      <form class="grid gap-5" onSubmit={submit}>
        <div class="field">
          <label class="label" for="password">
            Password
          </label>
          <input
            class="input"
            id="password"
            name="password"
            type="password"
            autocomplete="current-password"
            placeholder="Password"
            required
            autofocus
            ref={passwordInput}
            value={form.data.password}
            onInput={(event) => form.setData('password', event.currentTarget.value)}
            aria-invalid={form.errors.password ? 'true' : undefined}
            aria-describedby={form.errors.password ? 'password-error' : undefined}
          />
          <InputError id="password-error" message={form.errors.password} />
        </div>

        <button type="submit" class="btn w-full" disabled={form.processing}>
          Confirm password
        </button>
      </form>
    </AuthLayout>
  )
}
