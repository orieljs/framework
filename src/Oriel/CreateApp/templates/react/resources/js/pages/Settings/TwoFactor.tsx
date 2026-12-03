import { route, useForm, type PageProps } from '@orieljs/inertia-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import Field from '@/components/Field'
import AppLayout from '@/layouts/AppLayout'
import SettingsLayout from '@/layouts/SettingsLayout'
import { fetchRecoveryCodes, fetchSetup, whilePageShown, type TwoFactorSetup } from '@/lib/two-factor'

/** The setup key, read-only, with a Copy button that says "Copied" for two seconds (also to screen readers). */
function SetupKey({ secret }: { secret: string }) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  return (
    <div className="field">
      <label className="label" htmlFor="setup_key">
        Setup key
      </label>
      <div className="setup-key">
        <input className="input" id="setup_key" readOnly value={secret} />
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => void navigator.clipboard?.writeText(secret).then(() => setCopied(true), () => {})}>
          {copied ? 'Copied' : 'Copy'}
        </button>
        <span className="sr-only" aria-live="polite">
          {copied ? 'Copied' : ''}
        </span>
      </div>
    </div>
  )
}

/** The recovery codes, shown once after they're made, with a link that saves them as recovery-codes.txt. */
function RecoveryCodes({ codes }: { codes: string[] }) {
  return (
    <div className="grid gap-3">
      <p className="description">
        Store these recovery codes somewhere safe. Each one logs you in once if you lose your authenticator app, and they
        aren't shown again.
      </p>
      <ul role="list" aria-label="Recovery codes" className="recovery-codes">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="actions">
        <a className="btn btn-quiet btn-sm" href={`data:text/plain;charset=utf-8,${encodeURIComponent(`${codes.join('\n')}\n`)}`} download="recovery-codes.txt">
          Download codes
        </a>
      </div>
    </div>
  )
}

export default function TwoFactor({ enabled, settingUp, showRecoveryCodes }: PageProps<'Settings/TwoFactor'>) {
  const actions = useForm({})
  const confirmation = useForm({ code: '' })
  // Fetched, never props: the setup key and QR code while setting up, the recovery codes once after a change.
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null)
  const [codes, setCodes] = useState<string[] | null>(null)
  const props = useRef({ enabled, settingUp, showRecoveryCodes })
  props.current = { enabled, settingUp, showRecoveryCodes }

  useEffect(() => {
    let current = true
    const load = () => {
      const now = props.current
      if (now.settingUp) void fetchSetup().then((value) => current && setSetup(value ?? null))
      else setSetup(null)
      if (now.enabled && now.showRecoveryCodes) void fetchRecoveryCodes().then((value) => current && setCodes(value ?? null))
      else setCodes(null)
    }
    load()
    // Put away for Back, the page drops what it fetched before it freezes; brought back, it fetches again.
    const drop = () =>
      flushSync(() => {
        setSetup(null)
        setCodes(null)
      })
    const stop = whilePageShown(drop, load)
    return () => {
      current = false
      stop()
    }
  }, [enabled, settingUp, showRecoveryCodes])

  const confirm = (event: FormEvent) => {
    event.preventDefault()
    confirmation.post(route('two-factor.confirm'), {
      preserveScroll: true,
      preserveState: 'errors',
      onFinish: () => confirmation.reset(),
    })
  }

  return (
    <AppLayout title="Two-factor settings">
      <SettingsLayout>
        <section className="card section">
          <div className="grid content-start gap-1">
            <h2 className="section-title">Two-factor authentication</h2>
            <p className="description">Ask for a code from your authenticator app as well as your password when you log in</p>
          </div>

          <div className="form">
            {enabled ? (
              <>
                <p className="text-sm text-body">Two-factor authentication is on. Logging in asks for a code from your app.</p>
                {codes ? <RecoveryCodes codes={codes} /> : null}
                <div className="actions">
                  <button type="button" className="btn btn-quiet" disabled={actions.processing} onClick={() => actions.post(route('two-factor.regenerate-recovery-codes'), { preserveScroll: true, preserveState: false })}>
                    Regenerate recovery codes
                  </button>
                  <button type="button" className="btn btn-danger" disabled={actions.processing} onClick={() => actions.delete(route('two-factor.disable'), { preserveScroll: true, preserveState: false })}>
                    Disable two-factor
                  </button>
                </div>
              </>
            ) : settingUp ? (
              <>
                <p className="text-sm text-body">Scan the QR code with your authenticator app, or type in the setup key, then enter the code it shows.</p>
                {setup ? (
                  <>
                    <img className="qr-code" src={setup.qrCode} alt="QR code" width={192} height={192} />
                    <SetupKey secret={setup.secretKey} />
                  </>
                ) : null}
                <form className="grid gap-4" onSubmit={confirm}>
                  <Field
                    id="code"
                    label="Code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    value={confirmation.data.code}
                    onChange={(event) => confirmation.setData('code', event.target.value)}
                    error={confirmation.errors.code}
                  />
                  <div className="actions">
                    <button type="submit" className="btn" disabled={confirmation.processing}>
                      Confirm
                    </button>
                    <button type="button" className="btn btn-ghost" disabled={actions.processing} onClick={() => actions.delete(route('two-factor.disable'), { preserveScroll: true, preserveState: false })}>
                      Cancel
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <>
                <p className="text-sm text-body">When it's on, logging in asks for a code from an authenticator app on your phone as well as your password.</p>
                <div className="actions">
                  <button type="button" className="btn" disabled={actions.processing} onClick={() => actions.post(route('two-factor.enable'), { preserveScroll: true, preserveState: false })}>
                    Enable two-factor
                  </button>
                </div>
              </>
            )}
          </div>
        </section>
      </SettingsLayout>
    </AppLayout>
  )
}
