import { createHmac, timingSafeEqual } from 'node:crypto'

/** The cookie `/<secret>` sets while the app is down (Laravel's laravel_maintenance). */
export const BYPASS_COOKIE = 'oriel_maintenance'

/** How long the bypass lasts, as Laravel's: 12 hours. */
export const BYPASS_SECONDS = 12 * 60 * 60

const mac = (expiresAt: number, secret: string) => createHmac('sha256', secret).update(String(expiresAt)).digest('hex')

/** Laravel's MaintenanceModeBypassCookie::create(): its expiry and an HMAC of it keyed by the secret, as base64 JSON. */
export function bypassCookieValue(secret: string, now = Date.now()): { value: string; expiresAt: number } {
  const expiresAt = Math.floor(now / 1000) + BYPASS_SECONDS
  return { value: Buffer.from(JSON.stringify({ expires_at: expiresAt, mac: mac(expiresAt, secret) })).toString('base64'), expiresAt }
}

/** Laravel's MaintenanceModeBypassCookie::isValid(): made with this secret, and not expired. */
export function isValidBypassCookie(value: string | undefined, secret: string, now = Date.now()): boolean {
  if (value === undefined || value === '') return false
  let payload: unknown
  try {
    payload = JSON.parse(Buffer.from(value, 'base64').toString('utf8'))
  } catch {
    return false
  }
  if (typeof payload !== 'object' || payload === null) return false
  const { expires_at: expiresAt, mac: given } = payload as { expires_at?: unknown; mac?: unknown }
  if (typeof expiresAt !== 'number' || typeof given !== 'string') return false
  const expected = Buffer.from(mac(expiresAt, secret))
  const actual = Buffer.from(given)
  return expected.length === actual.length && timingSafeEqual(expected, actual) && expiresAt >= Math.floor(now / 1000)
}
