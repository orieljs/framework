import { Head, route, useForm, usePage } from '@orieljs/inertia-solid'
import { createSignal, Show } from 'solid-js'
import InputError from '@/components/InputError'
import AuthLayout from '@/layouts/AuthLayout'

interface ChallengeForm {
  code: string
  recovery_code: string
}

export default function TwoFactorChallenge() {
  const page = usePage()
  // A wrong recovery code comes back to the recovery code field.
  const [recovery, setRecovery] = createSignal(page.props.errors.recovery_code !== undefined)

  const form = useForm<ChallengeForm>({ code: '', recovery_code: '' })

  const submit = (event: SubmitEvent) => {
    event.preventDefault()
    form.post(route('two-factor.login.store'), {
      onFinish: () => form.reset(),
    })
  }

  const toggle = () => {
    setRecovery(!recovery())
    form.clearErrors()
    form.reset()
  }

  return (
    <AuthLayout
      title={recovery() ? 'Recovery code' : 'Authentication code'}
      description={
        recovery()
          ? 'Please confirm access to your account by entering one of your emergency recovery codes.'
          : 'Enter the authentication code provided by your authenticator application.'
      }
    >
      <Head title="Two-factor authentication" />

      <form class="grid gap-5" onSubmit={submit}>
        <Show
          when={recovery()}
          fallback={
            <div class="field">
              <label class="label" for="code">
                Code
              </label>
              <input
                class="input"
                id="code"
                name="code"
                inputmode="numeric"
                autocomplete="one-time-code"
                required
                autofocus
                ref={(input) => queueMicrotask(() => input.focus())}
                value={form.data.code}
                onInput={(event) => form.setData('code', event.currentTarget.value)}
                aria-invalid={form.errors.code ? 'true' : undefined}
                aria-describedby={form.errors.code ? 'code-error' : undefined}
              />
              <InputError id="code-error" message={form.errors.code} />
            </div>
          }
        >
          <div class="field">
            <label class="label" for="recovery_code">
              Recovery code
            </label>
            <input
              class="input"
              id="recovery_code"
              name="recovery_code"
              autocomplete="off"
              required
              autofocus
              ref={(input) => queueMicrotask(() => input.focus())}
              value={form.data.recovery_code}
              onInput={(event) => form.setData('recovery_code', event.currentTarget.value)}
              aria-invalid={form.errors.recovery_code ? 'true' : undefined}
              aria-describedby={form.errors.recovery_code ? 'recovery_code-error' : undefined}
            />
            <InputError id="recovery_code-error" message={form.errors.recovery_code} />
          </div>
        </Show>

        <button type="submit" class="btn w-full" disabled={form.processing}>
          Continue
        </button>

        <button type="button" class="btn btn-ghost mx-auto" onClick={toggle}>
          {recovery() ? 'Use an authentication code' : 'Use a recovery code'}
        </button>
      </form>
    </AuthLayout>
  )
}
