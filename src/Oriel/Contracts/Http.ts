import { token } from './Container'
import type { Session } from './Session'
import type { Rules, ValidatedInput } from './Validation'
import type { InferValidatedType } from './ValidationTypes'

/** Web-standard body/headers init types, derived from the runtime's global Response/Headers (no DOM lib needed). */
export type BodyInit = ConstructorParameters<typeof Response>[0]
export type HeadersInit = ConstructorParameters<typeof Headers>[0]

export interface UploadedFile {
  readonly clientName: string
  readonly mimeType: string
  readonly size: number
  extension(): string
  /** The extension of the name the browser gave the file, lower-cased ('' without one). */
  clientExtension(): string
  /** A random 40-character name with extension(): the name store() gives the file. */
  hashName(): string
  arrayBuffer(): Promise<ArrayBuffer>
  text(): Promise<string>
  stream(): ReadableStream<Uint8Array>
  /** Stores on a Filesystem disk. Returns the stored path. */
  store(directory: string, disk?: string): Promise<string>
  storeAs(directory: string, name: string, disk?: string): Promise<string>
}

/**
 * Oriel's request wrapper (one per request, scoped).
 * The Http kernel awaits `load()` before any middleware runs, so every input accessor below is synchronous.
 */
export interface HttpRequest {
  readonly raw: Request
  load(): Promise<this>
  method(): string
  isMethod(method: string): boolean
  url(): string
  fullUrl(): string
  path(): string
  is(...patterns: string[]): boolean
  routeIs(...names: string[]): boolean
  header(name: string): string | undefined
  header(name: string, defaultValue: string): string
  bearerToken(): string | undefined
  ip(): string | undefined
  /** The raw body as text (Laravel's getContent()); '' when there is none. */
  content(): string
  expectsJson(): boolean
  ajax(): boolean
  query<T = unknown>(key?: string, defaultValue?: T): T
  input<T = unknown>(key?: string, defaultValue?: T): T
  all(): Record<string, unknown>
  only(...keys: string[]): Record<string, unknown>
  except(...keys: string[]): Record<string, unknown>
  has(...keys: string[]): boolean
  filled(key: string): boolean
  boolean(key: string, defaultValue?: boolean): boolean
  integer(key: string, defaultValue?: number): number
  merge(values: Record<string, unknown>): this
  file(key: string): UploadedFile | undefined
  cookie(name: string): string | undefined
  /** Replace the parsed request cookies (EncryptCookies calls this after decrypting). */
  setCookies(cookies: Record<string, string>): void
  /** Route parameter (after model binding), or every parameter when called with no key. */
  route<T = unknown>(key?: string): T
  session(): Session
  /**
   * The signed-in user, found through the request's guard (the default one, or the one named) the first time it is
   * asked for, then the same instance for the rest of the request. Undefined for a guest.
   */
  user<T = unknown>(guard?: string): Promise<T | undefined>
  /** How user() finds the user (Auth sets it). The resolver may return a promise. */
  setUserResolver(resolver: (guard?: string) => unknown): void
  /**
   * Validates this request's input via the ValidationFactory; throws a Validation OrielError (422) on failure. The
   * validated data is typed from the rules: `validate({ title: 'required|string' })` is `{ title: string }`.
   */
  validate<const R extends Rules>(
    rules: R,
    messages?: Record<string, string>,
    attributes?: Record<string, string>,
  ): Promise<InferValidatedType<R>>
  /**
   * What the last `validate()` (this request's, or a FormRequest's) returned, as a ValidatedInput. Throws before any.
   * Give the data's type as `T`; a FormRequest's or validate()'s own return value is typed already.
   */
  safe<T extends object = Record<string, unknown>>(): ValidatedInput<T>
}
/**
 * Where a request keeps what its last validation returned, for `safe()`: Validation's FormRequest writes it, Http's
 * request reads it.
 */
export const VALIDATED_INPUT: unique symbol = Symbol.for('oriel:http.validatedInput')
/**
 * Where a request keeps what `cache.headers` wrote on its response, so the kernel can take it back when a cookie is added
 * on the way out (the `web` group's session cookie): Routing's SetCacheHeaders writes it, Http's kernel reads it.
 */
export const CACHE_HEADERS: unique symbol = Symbol.for('oriel:http.cacheHeaders')
/** What `cache.headers` wrote: its Cache-Control and the one it replaced, its ETag, and the response a 304 replaced. */
export interface CacheHeadersRecord {
  cacheControl?: { written: string; replaced: string | null }
  etag?: string
  /** The response a 304 replaced, with the headers it had before `cache.headers` ran. */
  full?: { status: number; statusText: string; headers: Headers; body: Uint8Array<ArrayBuffer> }
}
export const HttpRequest = token<HttpRequest>('Http.Request')

export type Next = (request: HttpRequest) => Promise<Response>
export interface Middleware {
  handle(request: HttpRequest, next: Next, ...parameters: string[]): Promise<Response>
  terminate?(request: HttpRequest, response: Response): Promise<void>
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type MiddlewareClass = new (...args: any[]) => Middleware

/** The object passed to Application.configure().withMiddleware(m => …), like Laravel's Middleware class. */
export interface MiddlewareConfigurator {
  append(...middleware: MiddlewareClass[]): this
  prepend(...middleware: MiddlewareClass[]): this
  web(options: { append?: MiddlewareClass[]; prepend?: MiddlewareClass[]; remove?: MiddlewareClass[] }): this
  api(options: { append?: MiddlewareClass[]; prepend?: MiddlewareClass[]; remove?: MiddlewareClass[] }): this
  /** Takes middleware out of the global list. */
  remove(...middleware: MiddlewareClass[]): this
  /** A copy of the global list, in order (Laravel 11's getGlobalMiddleware()). */
  getGlobalMiddleware(): MiddlewareClass[]
  /** Fields TrimStrings leaves as sent (dotted keys), and callbacks that leave a whole request untouched. */
  trimStrings(options: { except?: Array<string | ((request: HttpRequest) => boolean)> }): this
  /** Callbacks that leave a whole request's empty strings as sent. */
  convertEmptyStringsToNull(options: { except?: Array<(request: HttpRequest) => boolean> }): this
  /** Answers only APP_URL's host and its subdomains, and the hosts listed; another host is a 404. Off in local and testing. */
  trustHosts(options?: { at?: Array<string | RegExp> | (() => Array<string | RegExp>); subdomains?: boolean }): this
  /** Paths that still answer while the app is down for maintenance. */
  preventRequestsDuringMaintenance(options: { except?: string[] }): this
  alias(aliases: Record<string, MiddlewareClass>): this
  group(name: string, middleware: Array<MiddlewareClass | string>): this
  validateCsrfTokens(options: { except: string[] }): this
  redirectGuestsTo(url: string | ((request: HttpRequest) => string)): this
  /** Where the `guest` middleware sends a signed-in user. */
  redirectUsersTo(url: string | ((request: HttpRequest) => string)): this
}

export interface HttpKernel {
  handle(request: Request): Promise<Response>
  terminate?(request: Request, response: Response): Promise<void>
}
export const HttpKernel = token<HttpKernel>('Http.Kernel')

export interface ResponseFactory {
  make(content?: BodyInit | null, status?: number, headers?: HeadersInit): Response
  json(data: unknown, status?: number, headers?: HeadersInit): Response
  noContent(status?: number): Response
  /** Renders the view into an HTML response. */
  view(name: string, data?: Record<string, unknown>, status?: number, headers?: HeadersInit): Promise<Response>
  download(path: string, name?: string, headers?: HeadersInit): Promise<Response>
  /** Sends the file inline, for the browser to show (download() sends it as an attachment). */
  file(path: string, headers?: HeadersInit): Promise<Response>
  stream(body: ReadableStream, status?: number, headers?: HeadersInit): Response
}
export const ResponseFactory = token<ResponseFactory>('Http.ResponseFactory')
