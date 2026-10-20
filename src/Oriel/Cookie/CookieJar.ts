import type { Cookie, CookieJar as CookieJarContract } from '@orieljs/contracts'

export interface CookieDefaults {
  path?: string
  domain?: string | undefined
  secure?: boolean
  sameSite?: Cookie['sameSite']
}

type CookieOptions = Partial<Omit<Cookie, 'name' | 'value' | 'minutes'>>

/** Laravel's CookieJar. One per request scope: queued cookies are attached by AddQueuedCookiesToResponse. */
export class CookieJar implements CookieJarContract {
  readonly #queued = new Map<string, Cookie>()
  readonly #defaults: Required<Omit<CookieDefaults, 'domain'>> & { domain: string | undefined }

  constructor(defaults: CookieDefaults = {}) {
    this.#defaults = {
      path: defaults.path ?? '/',
      domain: defaults.domain ?? undefined,
      secure: defaults.secure ?? false,
      sameSite: defaults.sameSite ?? 'lax',
    }
  }

  make(name: string, value: string, minutes = 0, options: CookieOptions = {}): Cookie {
    const domain = options.domain ?? this.#defaults.domain
    return {
      name,
      value,
      minutes,
      path: options.path ?? this.#defaults.path,
      ...(domain === undefined ? {} : { domain }),
      secure: options.secure ?? this.#defaults.secure,
      httpOnly: options.httpOnly ?? true,
      sameSite: options.sameSite ?? this.#defaults.sameSite,
    }
  }

  /** 400 days, as in Laravel: the longest lifetime browsers keep a cookie. */
  forever(name: string, value: string, options: CookieOptions = {}): Cookie {
    return this.make(name, value, 576000, options)
  }

  /** An expired cookie that makes the browser delete it. */
  forget(name: string, options: CookieOptions = {}): Cookie {
    return this.make(name, '', -2628000, options)
  }

  /** Queue a cookie for the response. A cookie with the same name and path replaces the earlier one. */
  queue(cookie: Cookie): void {
    this.#queued.set(`${cookie.name}\0${cookie.path}`, cookie)
  }

  queued(): Cookie[] {
    return [...this.#queued.values()]
  }

  hasQueued(name: string, path?: string): boolean {
    return this.queuedCookie(name, path) !== undefined
  }

  queuedCookie(name: string, path?: string): Cookie | undefined {
    return this.queued().find((cookie) => cookie.name === name && (path === undefined || cookie.path === path))
  }

  unqueue(name: string, path?: string): void {
    for (const [key, cookie] of this.#queued) {
      if (cookie.name === name && (path === undefined || cookie.path === path)) this.#queued.delete(key)
    }
  }
}
