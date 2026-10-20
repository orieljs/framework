import type { HttpRequest, Session, UploadedFile } from '@orieljs/contracts'
import { Arr, Str } from '@orieljs/support'

export interface FakeRequestOptions {
  method?: string
  url?: string
  headers?: Record<string, string>
  input?: Record<string, unknown>
  route?: Record<string, unknown>
  /** Send `Accept: application/json`. */
  json?: boolean
}

/**
 * A small stand-in for Http's IncomingRequest (the tests never import @orieljs/http). Cookies come from the
 * `cookie` header, like the real request, and setCookies() replaces them (HttpRequest.setCookies()).
 */
export class FakeRequest {
  readonly raw: Request
  #cookies: Record<string, string>
  #userResolver: (guard?: string) => unknown = () => undefined
  readonly #input: Record<string, unknown>
  readonly #route: Record<string, unknown>
  readonly #headers: Headers
  readonly #method: string
  readonly #url: URL

  constructor(options: FakeRequestOptions = {}) {
    this.#method = (options.method ?? 'GET').toUpperCase()
    this.#url = new URL(options.url ?? 'http://localhost/')
    this.#headers = new Headers(options.headers ?? {})
    if (options.json === true) this.#headers.set('accept', 'application/json')
    this.#input = { ...Object.fromEntries(this.#url.searchParams), ...(options.input ?? {}) }
    this.#route = options.route ?? {}
    this.raw = new Request(this.#url, { method: this.#method, headers: this.#headers })
    this.#cookies = {}
    for (const part of (this.#headers.get('cookie') ?? '').split(';')) {
      const index = part.indexOf('=')
      if (index > 0) this.#cookies[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim())
    }
  }

  async load(): Promise<this> { return this }
  method(): string { return this.#method }
  isMethod(method: string): boolean { return this.#method === method.toUpperCase() }
  url(): string { return `${this.#url.origin}${this.#url.pathname}` }
  fullUrl(): string { return this.#url.href }
  path(): string { const p = this.#url.pathname.replace(/^\/+|\/+$/g, ''); return p === '' ? '/' : p }
  is(...patterns: string[]): boolean {
    const path = decodeURIComponent(this.path())
    return patterns.some((pattern) => Str.is(pattern, path))
  }
  routeIs(): boolean { return false }
  header(name: string, defaultValue?: string): string | undefined { return this.#headers.get(name) ?? defaultValue }
  bearerToken(): string | undefined {
    const header = this.#headers.get('authorization') ?? ''
    return header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : undefined
  }
  ip(): string | undefined { return '127.0.0.1' }
  expectsJson(): boolean { return (this.#headers.get('accept') ?? '').includes('json') || this.ajax() }
  ajax(): boolean { return this.#headers.get('x-requested-with') === 'XMLHttpRequest' }
  query<T>(key?: string, defaultValue?: T): T { return Arr.get(Object.fromEntries(this.#url.searchParams), key, defaultValue) }
  input<T>(key?: string, defaultValue?: T): T { return Arr.get(this.#input, key, defaultValue) }
  all(): Record<string, unknown> { return { ...this.#input } }
  only(...keys: string[]): Record<string, unknown> { return Arr.only(this.#input, keys) }
  except(...keys: string[]): Record<string, unknown> { return Arr.except(this.#input, keys) }
  has(...keys: string[]): boolean { return keys.every((key) => Arr.has(this.#input, key)) }
  filled(key: string): boolean { const v = this.input(key); return v !== undefined && v !== null && v !== '' }
  boolean(key: string, defaultValue = false): boolean { return Boolean(this.input(key, defaultValue)) }
  integer(key: string, defaultValue = 0): number { return Number(this.input(key, defaultValue)) }
  merge(values: Record<string, unknown>): this { Object.assign(this.#input, values); return this }
  file(): UploadedFile | undefined { return undefined }
  cookie(name: string): string | undefined { return this.#cookies[name] }
  cookies(): Record<string, string> { return { ...this.#cookies } }
  setCookies(cookies: Record<string, string>): void { this.#cookies = { ...cookies } }
  route<T>(key?: string): T { return (key === undefined ? this.#route : this.#route[key]) as T }
  session(): Session { throw new Error('FakeRequest.session() is not used by these tests') }
  async user<T>(guard?: string): Promise<T | undefined> { return (await this.#userResolver(guard)) as T | undefined }
  setUserResolver(resolver: (guard?: string) => unknown): void { this.#userResolver = resolver }
  async validate<T>(): Promise<T> { throw new Error('FakeRequest.validate() is not used by these tests') }
}

/** A FakeRequest typed as the HttpRequest contract. */
export const fakeRequest = (options: FakeRequestOptions = {}): FakeRequest & HttpRequest =>
  new FakeRequest(options) as FakeRequest & HttpRequest
