import { route, router } from '@orieljs/inertia-client'

/**
 * The two-factor settings page fetches what it shows while an authenticator app is set up, and the recovery codes, as
 * JSON: none of them is in the page's props, so none reaches the browser's history or the session. The requests stay
 * on the page's own origin and ask for JSON, so a stale password confirmation answers 423 instead of redirecting.
 */

/** What the page shows while an app is being set up. */
export interface TwoFactorSetup {
  /** The QR code, as an image URL. */
  qrCode: string
  /** The setup key, for typing in by hand. */
  secretKey: string
}

/** An answer the page has no use for. */
export class TwoFactorRequestError extends Error {
  override readonly name = 'TwoFactorRequestError'

  constructor(readonly status: number) {
    super(`The two-factor request was answered with status ${status}.`)
  }
}

type JsonRoute = 'two-factor.qr-code' | 'two-factor.secret-key' | 'two-factor.recovery-codes'

/** Signed out (401), nothing to show any more (404), or a password confirmation that ran out (423). */
const REFUSED = new Set([401, 404, 423])

/** The answer's JSON; undefined when it was refused. Any other answer throws, so a server error can't loop. */
async function ask<T>(name: JsonRoute): Promise<T | undefined> {
  const response = await fetch(route(name), { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
  if (REFUSED.has(response.status)) return undefined
  if (response.status !== 200) throw new TwoFactorRequestError(response.status)
  return (await response.json()) as T
}

/** A refusal: the page's own route again, which sends the browser to log in, to confirm the password, or fresh props. */
const visitPage = () => router.visit(route('two-factor.show'), { replace: true })

/** The QR code (as an image URL) and the setup key of the app being set up; undefined when refused. */
export async function fetchSetup(): Promise<TwoFactorSetup | undefined> {
  const [qr, key] = await Promise.all([ask<{ svg: string; url: string }>('two-factor.qr-code'), ask<{ secretKey: string }>('two-factor.secret-key')])
  if (qr === undefined || key === undefined) {
    visitPage()
    return undefined
  }
  return { qrCode: `data:image/svg+xml;base64,${btoa(qr.svg)}`, secretKey: key.secretKey }
}

/** The recovery codes of the confirmed app; undefined when refused. */
export async function fetchRecoveryCodes(): Promise<string[] | undefined> {
  const codes = await ask<string[]>('two-factor.recovery-codes')
  if (codes === undefined) visitPage()
  return codes
}

/**
 * While the page is open: `drop` when the browser puts it away (`pagehide`), so the back/forward cache keeps nothing
 * secret, and `restore` when it brings it back from that cache. Returns the function that stops both.
 */
export function whilePageShown(drop: () => void, restore: () => void): () => void {
  const onHide = () => drop()
  const onShow = (event: PageTransitionEvent) => {
    if (event.persisted) restore()
  }
  window.addEventListener('pagehide', onHide)
  window.addEventListener('pageshow', onShow)
  return () => {
    window.removeEventListener('pagehide', onHide)
    window.removeEventListener('pageshow', onShow)
  }
}
