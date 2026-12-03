import { route, useForm, type PageProps } from '@orieljs/inertia-solid'
import { createEffect, createSignal, For, Match, onCleanup, onMount, Show, Switch, untrack } from 'solid-js'
import HeadingSmall from '@/components/HeadingSmall'
import InputError from '@/components/InputError'
import AppLayout, { PageTitle } from '@/layouts/AppLayout'
import SettingsLayout from '@/layouts/SettingsLayout'
import { fetchRecoveryCodes, fetchSetup, whilePageShown, type TwoFactorSetup } from '@/lib/two-factor'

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
  // Fetched, never props: the setup key and QR code while setting up, the recovery codes once after a change.
  const [setup, setSetup] = createSignal<TwoFactorSetup | null>(null)
  const [codes, setCodes] = createSignal<string[] | null>(null)
  let asked = 0

  const load = () => {
    // An answer that arrives after the props changed, or after the page went, is dropped.
    const ask = ++asked
    if (props.settingUp) void fetchSetup().then((value) => ask === asked && setSetup(value ?? null))
    else setSetup(null)
    if (props.enabled && props.showRecoveryCodes) void fetchRecoveryCodes().then((value) => ask === asked && setCodes(value ?? null))
    else setCodes(null)
  }

  // In the browser only, again whenever the props it reads change.
  createEffect(load)
  onMount(() => {
    // Put away for Back, the page drops what it fetched; brought back, it fetches again.
    const stop = whilePageShown(
      () => {
        setSetup(null)
        setCodes(null)
      },
      () => untrack(load),
    )
    onCleanup(stop)
  })
  onCleanup(() => asked++)

  const confirm = (event: SubmitEvent) => {
    event.preventDefault()
    confirmation.post(route('two-factor.confirm'), {
      preserveScroll: true,
      preserveState: 'errors',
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
              <Show when={codes()}>{(list) => <RecoveryCodes codes={list()} />}</Show>
              <div class="actions">
                <button type="button" class="btn btn-quiet" disabled={actions.processing} onClick={() => actions.post(route('two-factor.regenerate-recovery-codes'), { preserveScroll: true, preserveState: false })}>
                  Regenerate recovery codes
                </button>
                <button type="button" class="btn btn-danger" disabled={actions.processing} onClick={() => actions.delete(route('two-factor.disable'), { preserveScroll: true, preserveState: false })}>
                  Disable two-factor
                </button>
              </div>
            </Match>
            <Match when={props.settingUp}>
              {
                <>
                  <p class="text-sm text-body">Scan the QR code with your authenticator app, or type in the setup key, then enter the code it shows.</p>
                  <Show when={setup()}>
                    {(fetched) => (
                      <>
                        <img class="qr-code" src={fetched().qrCode} alt="QR code" width={192} height={192} />
                        <SetupKey secret={fetched().secretKey} />
                      </>
                    )}
                  </Show>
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
                      <button type="button" class="btn btn-ghost" disabled={actions.processing} onClick={() => actions.delete(route('two-factor.disable'), { preserveScroll: true, preserveState: false })}>
                        Cancel
                      </button>
                    </div>
                  </form>
                </>
              }
            </Match>
            <Match when={true}>
              <p class="text-sm text-body">When it's on, logging in asks for a code from an authenticator app on your phone as well as your password.</p>
              <div class="actions">
                <button type="button" class="btn" disabled={actions.processing} onClick={() => actions.post(route('two-factor.enable'), { preserveScroll: true, preserveState: false })}>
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
