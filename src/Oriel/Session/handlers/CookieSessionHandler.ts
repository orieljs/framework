import type { CookieJar, HttpRequest, SessionHandler } from '@orieljs/contracts'

/**
 * Laravel's CookieSessionHandler: the whole session lives in a cookie named after the session id, queued on the
 * request's CookieJar (EncryptCookies encrypts it). The payload records its own expiry.
 */
export class CookieSessionHandler implements SessionHandler {
  constructor(
    private readonly jar: () => CookieJar,
    private readonly request: () => HttpRequest | undefined,
    private readonly minutes: number,
    private readonly expireOnClose = false,
    private readonly clock: () => number = Date.now,
  ) {}

  async read(id: string): Promise<string> {
    const value = this.request()?.cookie(id)
    if (value === undefined || value === '') return ''
    try {
      const decoded = JSON.parse(value) as { data?: unknown; expires?: unknown }
      return typeof decoded.data === 'string' && typeof decoded.expires === 'number' && decoded.expires >= this.#now()
        ? decoded.data
        : ''
    } catch {
      return ''
    }
  }

  async write(id: string, data: string): Promise<void> {
    const jar = this.jar()
    const value = JSON.stringify({ data, expires: this.#now() + this.minutes * 60 })
    jar.queue(jar.make(id, value, this.expireOnClose ? 0 : this.minutes))
  }

  async destroy(id: string): Promise<void> {
    const jar = this.jar()
    jar.queue(jar.forget(id))
  }

  async gc(): Promise<void> {}

  #now(): number {
    return Math.floor(this.clock() / 1000)
  }
}
