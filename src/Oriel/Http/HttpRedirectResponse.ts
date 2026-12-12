import type { Cookie, HeadersInit, MessageBag, RedirectResponse } from '@orieljs/contracts'
import { HttpResponse, ResponseHeaders } from '@orieljs/support'
import { currentRequest, optionalCookieJar, optionalSession } from './context'

type ErrorsInput = Record<string, string | string[]> | MessageBag

/** A Set-Cookie value. `minutes` 0 is a session cookie; a negative value deletes the cookie. */
function serializeCookie(cookie: Cookie): string {
  const parts = [`${encodeURIComponent(cookie.name)}=${encodeURIComponent(cookie.value)}`, `Path=${cookie.path}`]
  if (cookie.domain !== undefined) parts.push(`Domain=${cookie.domain}`)
  if (cookie.secure) parts.push('Secure')
  if (cookie.httpOnly) parts.push('HttpOnly')
  parts.push(`SameSite=${cookie.sameSite.charAt(0).toUpperCase()}${cookie.sameSite.slice(1)}`)
  if (cookie.minutes < 0) parts.push('Max-Age=0', 'Expires=Thu, 01 Jan 1970 00:00:00 GMT')
  else if (cookie.minutes > 0) parts.push(`Max-Age=${Math.round(cookie.minutes * 60)}`)
  return parts.join('; ')
}

/**
 * Laravel's RedirectResponse. with()/withErrors()/withInput() flash to the request's Session immediately, like
 * Laravel; without a bound Session (an API-only app) they are skipped silently.
 */
export class HttpRedirectResponse implements RedirectResponse {
  readonly #headers: Headers

  constructor(
    readonly targetUrl: string,
    readonly status = 302,
    headers?: HeadersInit,
  ) {
    this.#headers = new Headers(headers)
  }

  with(key: string | Record<string, unknown>, value?: unknown): this {
    const session = optionalSession()
    if (session === undefined) return this
    if (typeof key === 'string') session.flash(key, value)
    else for (const [name, item] of Object.entries(key)) session.flash(name, item)
    return this
  }

  /** Flashes `errors` as { [bag]: { field: string[] } }, keeping the other bags already flashed. */
  withErrors(errors: ErrorsInput, bag = 'default'): this {
    const session = optionalSession()
    if (session === undefined) return this
    const source =
      typeof (errors as { toObject?: unknown }).toObject === 'function'
        ? (errors as MessageBag).toObject()
        : (errors as Record<string, string | string[]>)
    const normalized = Object.fromEntries(
      Object.entries(source).map(([field, messages]) => [field, Array.isArray(messages) ? [...messages] : [messages]]),
    )
    const existing = session.get<Record<string, Record<string, string[]>>>('errors', {})
    session.flash('errors', { ...existing, [bag]: normalized })
    return this
  }

  /** Flashes `input`, or the current request's input (files are never part of input()). */
  withInput(input?: Record<string, unknown>): this {
    const session = optionalSession()
    if (session === undefined) return this
    session.flashInput(input ?? currentRequest()?.input<Record<string, unknown>>() ?? {})
    return this
  }

  /**
   * Always a Set-Cookie header on this response (Laravel's RedirectResponse::withCookie). A bound CookieJar only
   * supplies the defaults (path, domain, secure, same-site); queueing would lose the cookie outside the web group.
   */
  withCookie(name: string, value: string, minutes = 0): this {
    const jar = optionalCookieJar()
    const cookie: Cookie =
      jar !== undefined
        ? jar.make(name, value, minutes)
        : { name, value, minutes, path: '/', secure: false, httpOnly: true, sameSite: 'lax' }
    this.#headers.append('Set-Cookie', serializeCookie(cookie))
    return this
  }

  header(name: string, value: string): this {
    this.#headers.set(name, value)
    return this
  }

  toResponse(): HttpResponse {
    const headers = new ResponseHeaders(this.#headers)
    headers.set('Location', this.targetUrl)
    return new HttpResponse(null, { status: this.status, headers })
  }
}
