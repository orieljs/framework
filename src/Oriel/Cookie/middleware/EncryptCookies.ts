import { Encrypter, type HttpRequest, type Middleware, type Next } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { CookieValuePrefix } from '../CookieValuePrefix'
import { parseCookieHeader, parseSetCookie, withHeaders } from '../serialize'

const neverEncrypt = new Set<string>()

/** Whether a Set-Cookie deletes the cookie (Max-Age <= 0, or Expires in the past): its value is left alone. */
function isDeletion(attributes: string, now = Date.now()): boolean {
  for (const part of attributes.split(';')) {
    const equals = part.indexOf('=')
    if (equals === -1) continue
    const key = part.slice(0, equals).trim().toLowerCase()
    const value = part.slice(equals + 1).trim()
    if (key === 'max-age' && Number(value) <= 0) return true
    if (key === 'expires' && Date.parse(value) <= now) return true
  }
  return false
}

/**
 * Laravel's EncryptCookies: request cookies are decrypted (and dropped when they don't decrypt), and every
 * Set-Cookie on the outgoing response is encrypted, whoever wrote it (queued on the CookieJar, or written straight
 * onto the response such as RedirectResponse.withCookie()), except the names in `except` and deletions. It runs
 * once, outermost in `web`, so every cookie is encrypted exactly once.
 */
export class EncryptCookies implements Middleware {
  /** Cookie names that are never encrypted (Laravel 11's $middleware->encryptCookies(except: [...])). */
  static except(cookies: string | string[]): void {
    for (const name of Array.isArray(cookies) ? cookies : [cookies]) neverEncrypt.add(name)
  }

  /** Forget the names added with except() (for tests). */
  static flushState(): void {
    neverEncrypt.clear()
  }

  /** Subclasses list cookie names that are not encrypted. */
  protected except: string[] = []

  #encrypter: Encrypter | undefined

  /** Resolved when there's a cookie to read or write, so a page that uses none works without APP_KEY. */
  protected get encrypter(): Encrypter {
    return (this.#encrypter ??= inject(Encrypter))
  }

  isDisabled(name: string): boolean {
    return this.except.includes(name) || neverEncrypt.has(name)
  }

  async handle(request: HttpRequest, next: Next): Promise<Response> {
    this.decrypt(request)
    return this.encrypt(await next(request))
  }

  protected decrypt(request: HttpRequest): void {
    const decrypted: Record<string, string> = {}
    for (const [name, value] of Object.entries(parseCookieHeader(request.header('cookie')))) {
      if (this.isDisabled(name)) {
        decrypted[name] = value
        continue
      }
      try {
        const keys = (this.encrypter as { getAllKeys?(): Uint8Array[] }).getAllKeys?.() ?? [this.encrypter.getKey()]
        const plain = CookieValuePrefix.validate(name, this.encrypter.decrypt<string>(value, false), keys)
        if (plain !== undefined) decrypted[name] = plain
      } catch {
        // A cookie that doesn't decrypt reads as absent (Laravel sets it to null). So does one on an app with no key: it
        // can't have set it, and an analytics cookie set by the browser mustn't take the page down.
      }
    }
    request.setCookies(decrypted)
  }

  protected encrypt(response: Response): Response {
    const cookies = response.headers.getSetCookie()
    if (cookies.length === 0) return response
    return withHeaders(response, (headers) => {
      headers.delete('Set-Cookie')
      for (const header of cookies) {
        const { name, value, attributes } = parseSetCookie(header)
        if (this.isDisabled(name) || isDeletion(attributes)) {
          headers.append('Set-Cookie', header)
          continue
        }
        const encrypted = this.encrypter.encrypt(CookieValuePrefix.create(name, this.encrypter.getKey()) + value, false)
        headers.append('Set-Cookie', `${name}=${encodeURIComponent(encrypted)}${attributes}`)
      }
    })
  }
}
