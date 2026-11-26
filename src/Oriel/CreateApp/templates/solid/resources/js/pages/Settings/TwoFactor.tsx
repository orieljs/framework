import { route, useForm, type PageProps } from '@orieljs/inertia-solid'
import { createSignal, For, Match, onCleanup, Show, Switch } from 'solid-js'
import HeadingSmall from '@/components/HeadingSmall'
import InputError from '@/components/InputError'
import AppLayout, { PageTitle } from '@/layouts/AppLayout'
import SettingsLayout from '@/layouts/SettingsLayout'

/** The setup key, read-only, with a Copy button that says "Copied" for two seconds (also to screen readers). */
function SetupKey(props: { secret: string }) {
  const [copied, setCopied] = createSignal(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  onCleanup(() => clearTimeout(timer))

  const copy = () =>
    void navigator.clipboard?.writeText(props.secret).then(
      () => {
        setCopied(true)
        clearTimeout(timer)
        timer = setTimeout(() => setCopied(false), 2000)
      },
      () => {},
    )

  return (
    <div class="field">
      <label class="label" for="setup_key">
        Setup key
      </label>
      <div class="setup-key">
        <input class="input" id="setup_key" readonly value={props.secret} />
        <button type="button" class="btn btn-quiet btn-sm" onClick={copy}>
          {copied() ? 'Copied' : 'Copy'}
        </button>
        <span class="sr-only" aria-live="polite">
          {copied() ? 'Copied' : ''}
        </span>
      </div>
    </div>
  )
}

/** The recovery codes, shown once after they're made, with a link that saves them as recovery-codes.txt. */
function RecoveryCodes(props: { codes: string[] }) {
  return (
    <div class="grid gap-3">
      <p class="description">
        Store these recovery codes somewhere safe. Each one logs you in once if you lose your authenticator app, and they
        aren't shown again.
      </p>
      <ul role="list" aria-label="Recovery codes" class="recovery-codes">
        <For each={props.codes}>{(code) => <li>{code}</li>}</For>
      </ul>
      <div class="actions">
        <a class="btn btn-quiet btn-sm" href={`data:text/plain;charset=utf-8,${encodeURIComponent(`${props.codes.join('\n')}\n`)}`} download="recovery-codes.txt">
          Download codes
        </a>
      </div>
    </div>
  )
}

export default function TwoFactor(props: PageProps<'Settings/TwoFactor'>) {
  const actions = useForm({})
  const confirmation = useForm({ code: '' })

  const confirm = (event: SubmitEvent) => {
    event.preventDefault()
    confirmation.post(route('two-factor.confirm'), {
      preserveScroll: true,
      onFinish: () => confirmation.reset(),
    })
  }

  return (
    <>
      <PageTitle title="Two-factor settings" />

      <section class="card section">
        <HeadingSmall title="Two-factor authentication" description="Ask for a code from your authenticator app as well as your password when you log in" />

        <div class="form">
          <Switch>
            <Match when={props.enabled}>
              <p class="text-sm text-body">Two-factor authentication is on. Logging in asks for a code from your app.</p>
              <Show when={props.recoveryCodes}>{(codes) => <RecoveryCodes codes={codes()} />}</Show>
              <div class="actions">
                <button type="button" class="btn btn-quiet" disabled={actions.processing} onClick={() => actions.post(route('two-factor.regenerate-recovery-codes'), { preserveScroll: true })}>
                  Regenerate recovery codes
                </button>
                <button type="button" class="btn btn-danger" disabled={actions.processing} onClick={() => actions.delete(route('two-factor.disable'), { preserveScroll: true })}>
                  Disable two-factor
                </button>
              </div>
            </Match>
            <Match when={props.setup}>
              {(setup) => (
                <>
                  <p class="text-sm text-body">Scan the QR code with your authenticator app, or type in the setup key, then enter the code it shows.</p>
                  <img class="qr-code" src={setup().qrCode} alt="QR code" width={192} height={192} />
                  <SetupKey secret={setup().secret} />
                  <form class="grid gap-4" onSubmit={confirm}>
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
                        value={confirmation.data.code}
                        onInput={(event) => confirmation.setData('code', event.currentTarget.value)}
                        aria-invalid={confirmation.errors.code ? 'true' : undefined}
                        aria-describedby={confirmation.errors.code ? 'code-error' : undefined}
                      />
                      <InputError id="code-error" message={confirmation.errors.code} />
                    </div>
                    <div class="actions">
                      <button type="submit" class="btn" disabled={confirmation.processing}>
                        Confirm
                      </button>
                      <button type="button" class="btn btn-ghost" disabled={actions.processing} onClick={() => actions.delete(route('two-factor.disable'), { preserveScroll: true })}>
                        Cancel
                      </button>
                    </div>
                  </form>
                </>
              )}
            </Match>
            <Match when={true}>
              <p class="text-sm text-body">When it's on, logging in asks for a code from an authenticator app on your phone as well as your password.</p>
              <div class="actions">
                <button type="button" class="btn" disabled={actions.processing} onClick={() => actions.post(route('two-factor.enable'), { preserveScroll: true })}>
                  Enable two-factor
                </button>
              </div>
            </Match>
          </Switch>
        </div>
      </section>
    </>
  )
}

TwoFactor.layout = [AppLayout, SettingsLayout]
