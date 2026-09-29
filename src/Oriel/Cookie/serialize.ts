import type { Cookie } from '@orieljs/contracts'

const SAME_SITE = { lax: 'Lax', strict: 'Strict', none: 'None' } as const

/** A Set-Cookie header value. Negative minutes delete the cookie; 0 is a session cookie. */
export function serializeCookie(cookie: Cookie, now: number = Date.now()): string {
  const parts: string[] = []
  if (cookie.minutes < 0) {
    parts.push(`${cookie.name}=`, 'Expires=Thu, 01 Jan 1970 00:00:00 GMT', 'Max-Age=0')
  } else {
    parts.push(`${cookie.name}=${encodeURIComponent(cookie.value)}`)
    if (cookie.minutes > 0) {
      parts.push(`Expires=${new Date(now + cookie.minutes * 60_000).toUTCString()}`, `Max-Age=${cookie.minutes * 60}`)
    }
  }
  parts.push(`Path=${cookie.path}`)
  if (cookie.domain !== undefined && cookie.domain !== '') parts.push(`Domain=${cookie.domain}`)
  if (cookie.secure) parts.push('Secure')
  if (cookie.httpOnly) parts.push('HttpOnly')
  parts.push(`SameSite=${SAME_SITE[cookie.sameSite]}`)
  return parts.join('; ')
}

export interface ParsedSetCookie {
  name: string
  value: string
  /** Everything after the name=value pair, including the leading '; ' (empty when there are no attributes). */
  attributes: string
}

const decode = (value: string): string => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** Splits a Set-Cookie header value into its name, decoded value and untouched attributes. */
export function parseSetCookie(header: string): ParsedSetCookie {
  const semicolon = header.indexOf(';')
  const pair = semicolon === -1 ? header : header.slice(0, semicolon)
  const equals = pair.indexOf('=')
  return {
    name: (equals === -1 ? pair : pair.slice(0, equals)).trim(),
    value: equals === -1 ? '' : decode(pair.slice(equals + 1).trim()),
    attributes: semicolon === -1 ? '' : header.slice(semicolon),
  }
}

/** Parses a Cookie request header (`a=1; b=2`). The first occurrence of a name wins. */
export function parseCookieHeader(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {}
  for (const part of (header ?? '').split(';')) {
    const equals = part.indexOf('=')
    if (equals === -1) continue
    const name = part.slice(0, equals).trim()
    if (name === '' || Object.hasOwn(cookies, name) || name === '__proto__') continue
    cookies[name] = decode(part.slice(equals + 1).trim())
  }
  return cookies
}

/** A copy of the response whose headers can be changed (Response.redirect() and fetch() headers are immutable). */
export function withHeaders(response: Response, change: (headers: Headers) => void): Response {
  const headers = new Headers(response.headers)
  change(headers)
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}
