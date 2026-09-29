import type { Cookie, HttpRequest } from '@orieljs/contracts'
import type { SessionConfig } from '../SessionManager'

/** A minimal Set-Cookie serializer, Session never imports Cookie. */
function serialize(cookie: Cookie): string {
  const parts = [`${cookie.name}=${encodeURIComponent(cookie.value)}`]
  if (cookie.minutes > 0) {
    parts.push(`Expires=${new Date(Date.now() + cookie.minutes * 60_000).toUTCString()}`, `Max-Age=${cookie.minutes * 60}`)
  }
  parts.push(`Path=${cookie.path}`)
  if (cookie.domain !== undefined && cookie.domain !== '') parts.push(`Domain=${cookie.domain}`)
  if (cookie.secure) parts.push('Secure')
  if (cookie.httpOnly) parts.push('HttpOnly')
  parts.push(`SameSite=${cookie.sameSite.charAt(0).toUpperCase()}${cookie.sameSite.slice(1)}`)
  return parts.join('; ')
}

/** Append the cookie's Set-Cookie straight onto the response (EncryptCookies encrypts response cookies). */
export function attachCookie(response: Response, cookie: Cookie): Response {
  const headers = new Headers(response.headers)
  headers.append('Set-Cookie', serialize(cookie))
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

/**
 * Whether a cookie should be Secure. An explicit `true`/`false` always wins; when `secure` is null/undefined
 * (the default, ruling F6), it follows Symfony's `setSecureDefault`: Secure when the request itself is HTTPS.
 */
function resolveSecure(secure: boolean | null | undefined, request: HttpRequest | undefined): boolean {
  return secure ?? (request !== undefined && request.url().startsWith('https:'))
}

/** Builds the session cookie (or XSRF-TOKEN) from session config, shared by StartSession and VerifyCsrfToken. */
export function sessionCookie(
  config: SessionConfig,
  options: { name: string; value: string; httpOnly: boolean },
  request?: HttpRequest,
): Cookie {
  return {
    name: options.name,
    value: options.value,
    minutes: config.expire_on_close === true ? 0 : (config.lifetime ?? 120),
    path: config.path ?? '/',
    ...(config.domain ? { domain: config.domain } : {}),
    secure: resolveSecure(config.secure, request),
    httpOnly: options.httpOnly,
    sameSite: config.same_site ?? 'lax',
  }
}
