import { Encrypter, type HttpRequest, type Middleware, type Next } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { CookieValuePrefix } from '../CookieValuePrefix'
import { parseCookieHeader, parseSetCookie, withHeaders } from '../serialize'

const neverEncrypt = new Set<string>()

/** A cookie that decrypted: its value, and the key whose name prefix it carried. */
interface Decrypted {
  value: string
  key: Uint8Array
}

// Per encrypter, the cookies that decrypted, by name and ciphertext as received: a browser sends the same ciphertext
// on every request until the cookie changes, and decrypting it again gives the same value. The oldest go first.
const MAX_REMEMBERED = 1000
const remembered = new WeakMap<Encrypter, Map<string, Decrypted>>()

function rememberedBy(encrypter: Encrypter): Map<string, Decrypted> {
  let cookies = remembered.get(encrypter)
  if (cookies === undefined) remembered.set(encrypter, (cookies = new Map()))
  return cookies
}

// Per request, the cookies it brought that decrypted, with their ciphertext as received: one the app sends back
// unchanged, read with the current key, goes back as the browser sent it instead of being encrypted again.
const received = new WeakMap<HttpRequest, Map<string, Decrypted & { ciphertext: string }>>()

/** The value without its prefix, and the key whose prefix matched; undefined when none does. */
function matchPrefix(name: string, plain: string, keys: Uint8Array[]): Decrypted | undefined {
  for (const key of keys) {
    const value = CookieValuePrefix.validate(name, plain, [key])
    if (value !== undefined) return { value, key }
  }
  return undefined
}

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
    return this.encrypt(await next(request), request)
  }

  protected decrypt(request: HttpRequest): void {
    const decrypted: Record<string, string> = {}
    const incoming = new Map<string, Decrypted & { ciphertext: string }>()
    let keys: Uint8Array[] | undefined
    for (const [name, value] of Object.entries(parseCookieHeader(request.header('cookie')))) {
      if (this.isDisabled(name)) {
        decrypted[name] = value
        continue
      }
      try {
        keys ??= (this.encrypter as { getAllKeys?(): Uint8Array[] }).getAllKeys?.() ?? [this.encrypter.getKey()]
        const cache = rememberedBy(this.encrypter)
        const id = `${name}\u0000${value}`
        // A remembered cookie counts only while the key it was read with still decrypts.
        let found = cache.get(id)
        if (found === undefined || !keys.includes(found.key)) {
          found = matchPrefix(name, this.encrypter.decrypt<string>(value, false), keys)
          if (found !== undefined) {
            cache.delete(id)
            cache.set(id, found)
            if (cache.size > MAX_REMEMBERED) cache.delete(cache.keys().next().value!)
          }
        }
        if (found !== undefined) {
          decrypted[name] = found.value
          incoming.set(name, { ...found, ciphertext: value })
        }
      } catch {
        // A cookie that doesn't decrypt reads as absent (Laravel sets it to null). So does one on an app with no key: it
        // can't have set it, and an analytics cookie set by the browser mustn't take the page down.
      }
    }
    request.setCookies(decrypted)
    received.set(request, incoming)
  }

  /** `request`, when given, lets a cookie sent back unchanged keep the ciphertext the browser sent. */
  protected encrypt(response: Response, request?: HttpRequest): Response {
    const cookies = response.headers.getSetCookie()
    if (cookies.length === 0) return response
    const incoming = request === undefined ? undefined : received.get(request)
    return withHeaders(response, (headers) => {
      headers.delete('Set-Cookie')
      for (const header of cookies) {
        const { name, value, attributes } = parseSetCookie(header)
        if (this.isDisabled(name) || isDeletion(attributes)) {
          headers.append('Set-Cookie', header)
          continue
        }
        const before = incoming?.get(name)
        const unchanged = before !== undefined && before.value === value && before.key === this.encrypter.getKey()
        const encrypted = unchanged ? before.ciphertext : this.encrypter.encrypt(CookieValuePrefix.create(name, this.encrypter.getKey()) + value, false)
        headers.append('Set-Cookie', `${name}=${encodeURIComponent(encrypted)}${attributes}`)
      }
    })
  }
}
