import type { HeadersInit, ResponseHeadersLike } from '@orieljs/contracts'

/** What a web `Headers` takes (headers, pairs, or a record, a value there may be a list), or response headers. */
export type HeadersSource = HeadersInit | ResponseHeadersLike | Iterable<readonly [string, string]>

type HeadersEntries = ReturnType<Headers['entries']>

/** RFC 9110's token: what a header name may be made of. */
const NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/
/**
 * What a header value may hold: tab, visible ASCII, space and Latin-1's upper half (what a server can send; web
 * Headers also refuses anything past Latin-1, and line breaks and NUL, which would end the header).
 */
const UNSENDABLE = /[^\t\x20-\x7e\x80-\xff]/

function checkName(name: string): string {
  if (!NAME.test(name)) throw new TypeError(`Invalid header name: ${JSON.stringify(name)}`)
  return name.toLowerCase()
}

function checkValue(name: string, value: string): string {
  const trimmed = String(value).trim()
  if (UNSENDABLE.test(trimmed)) throw new TypeError(`Invalid value for header ${JSON.stringify(name)}`)
  return trimmed
}

/**
 * A response's headers with web `Headers`' methods, without building one: names are case-insensitive, `get()` joins
 * a repeated header with `, `, and each `Set-Cookie` stays its own (`getSetCookie()`, and one entry each when
 * iterated). Iterating gives `[name, value]` pairs sorted by name, as web `Headers` does, so it passes as a
 * `HeadersInit`. `byName()` gives the stored lists in the order they were first set, for a server to write.
 */
class OrielResponseHeaders implements ResponseHeadersLike {
  readonly #values = new Map<string, string[]>()

  constructor(init?: HeadersSource) {
    if (init === undefined) return
    if (init instanceof OrielResponseHeaders) {
      for (const [name, values] of init.#values) this.#values.set(name, [...values])
    } else if (typeof Headers !== 'undefined' && init instanceof Headers) {
      init.forEach((value, name) => {
        if (name !== 'set-cookie') this.append(name, value)
      })
      for (const cookie of init.getSetCookie()) this.append('set-cookie', cookie)
    } else if (Symbol.iterator in init) {
      for (const pair of init as Iterable<readonly string[]>) {
        if (pair.length !== 2) throw new TypeError('A header pair must have a name and a value.')
        this.append(pair[0]!, pair[1]!)
      }
    } else {
      for (const [name, value] of Object.entries(init as Record<string, string | readonly string[]>)) {
        if (typeof value === 'string') this.append(name, value)
        else for (const each of value) this.append(name, each)
      }
    }
  }

  get(name: string): string | null {
    const values = this.#values.get(name.toLowerCase())
    return values === undefined ? null : values.join(', ')
  }

  set(name: string, value: string): void {
    this.#values.set(checkName(name), [checkValue(name, value)])
  }

  append(name: string, value: string): void {
    const key = checkName(name)
    const checked = checkValue(name, value)
    const values = this.#values.get(key)
    if (values === undefined) this.#values.set(key, [checked])
    else values.push(checked)
  }

  delete(name: string): void {
    this.#values.delete(name.toLowerCase())
  }

  has(name: string): boolean {
    return this.#values.has(name.toLowerCase())
  }

  getSetCookie(): string[] {
    return [...(this.#values.get('set-cookie') ?? [])]
  }

  forEach(callback: (value: string, name: string, headers: ResponseHeadersLike) => void): void {
    for (const [name, value] of this) callback(value, name, this)
  }

  // Typed as web Headers' own iterators (generators are those iterators at run time), so these headers read as Headers.
  entries(): HeadersEntries {
    return this.#entries() as unknown as HeadersEntries
  }

  keys(): ReturnType<Headers['keys']> {
    return (function* (entries: Iterable<[string, string]>) {
      for (const [name] of entries) yield name
    })(this.#entries()) as unknown as ReturnType<Headers['keys']>
  }

  values(): ReturnType<Headers['values']> {
    return (function* (entries: Iterable<[string, string]>) {
      for (const [, value] of entries) yield value
    })(this.#entries()) as unknown as ReturnType<Headers['values']>
  }

  [Symbol.iterator](): HeadersEntries {
    return this.entries()
  }

  *#entries(): Generator<[string, string]> {
    for (const name of [...this.#values.keys()].sort()) {
      const values = this.#values.get(name)!
      if (name === 'set-cookie') for (const value of values) yield [name, value]
      else yield [name, values.join(', ')]
    }
  }

  /** Each name (lower-cased) with its values, in the order first set: what a server writes, with no sorting. */
  byName(): IterableIterator<[string, readonly string[]]> {
    return this.#values.entries()
  }
}

/** A response's headers: the contract's type, so any implementation fits where these are named. */
export type ResponseHeaders = ResponseHeadersLike
export const ResponseHeaders: { new (init?: HeadersSource): ResponseHeaders; readonly prototype: ResponseHeaders } = OrielResponseHeaders
