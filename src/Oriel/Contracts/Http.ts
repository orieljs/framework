import { token } from './Container'
import type { Session } from './Session'
import type { Rules, ValidatedInput } from './Validation'
import type { InferValidatedType } from './ValidationTypes'

/** Web-standard body/headers init types, derived from the runtime's global Response/Headers (no DOM lib needed). */
export type BodyInit = ConstructorParameters<typeof Response>[0]
export type HeadersInit = ConstructorParameters<typeof Headers>[0]

/** A file sent as a body: its path, its size, and for a range its first and last byte (inclusive). */
export interface FileContent {
  readonly kind: 'file'
  readonly path: string
  readonly size: number
  readonly start?: number
  readonly end?: number
}

/** A body as Oriel holds it: text, bytes, a stream, a file, or none. */
export type ResponseContent = string | Uint8Array | ReadableStream<Uint8Array> | FileContent | null

/** A response's headers, with web `Headers`' methods; each Set-Cookie stays its own. */
export interface ResponseHeadersLike extends Iterable<[string, string]> {
  get(name: string): string | null
  set(name: string, value: string): void
  append(name: string, value: string): void
  delete(name: string): void
  has(name: string): boolean
  getSetCookie(): string[]
  forEach(callback: (value: string, name: string, headers: ResponseHeadersLike) => void): void
  entries(): ReturnType<Headers['entries']>
  keys(): ReturnType<Headers['keys']>
  values(): ReturnType<Headers['values']>
  [Symbol.iterator](): ReturnType<Headers['entries']>
  /** Each name (lower-cased) with its values, in the order first set: what a server writes. */
  byName(): IterableIterator<[string, readonly string[]]>
}

/**
 * Oriel's response (`HttpResponse` in Support): a status, headers, and the body as Oriel holds it, readable like a
 * web Response. Middleware, routes and the kernel pass it; a web Response is made only at the edges (`toWeb()`).
 */
export interface HttpResponse {
  status: number
  statusText: string
  content: ResponseContent
  readonly headers: ResponseHeadersLike
  readonly ok: boolean
  /** The body as a web stream, made the first time it's asked for. */
  readonly body: ReadableStream<Uint8Array> | null
  readonly bodyUsed: boolean
  text(): Promise<string>
  json<T = unknown>(): Promise<T>
  arrayBuffer(): Promise<ArrayBuffer>
  bytes(): Promise<Uint8Array<ArrayBuffer>>
  blob(): Promise<Blob>
  formData(): Promise<FormData>
  /** 'default', as a web Response made by the app reads. */
  readonly type: 'default'
  /** '', as a web Response made by the app reads. */
  readonly url: string
  readonly redirected: boolean
  clone(): HttpResponse
  toWeb(): Response
}

/**
 * Where a request comes from: Node's IncomingMessage (the server), or a web Request (Bun, app.handle(), tests).
 * `target` is the path and query as sent; `host` the Host header, or the server's own when there is none.
 */
export interface RequestSource {
  /** 'http' from Node's server (TLS ends before it); a web Request's own. */
  readonly scheme: 'http' | 'https'
  readonly method: string
  readonly target: string
  readonly host: string | undefined
  header(name: string): string | null
  headers(): Iterable<[string, string]>
  /** The body as a web stream, or null for none (GET and HEAD). */
  body(): ReadableStream<Uint8Array> | null
  /** Aborts when the client goes away before the answer is written. */
  signal(): AbortSignal
  clientAddress(): string | undefined
  /** The request as a web Request (made on demand). */
  toWeb(): Request
}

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
  /** The request as a web Request, made the first time it's read. */
  readonly raw: Request
  /** Where the request came from. */
  readonly source: RequestSource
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
  full?: { status: number; statusText: string; headers: ResponseHeadersLike; body: Uint8Array<ArrayBuffer> }
}
export const HttpRequest = token<HttpRequest>('Http.Request')

/** The rest of the pipeline: it answers with an HttpResponse. */
export type Next = (request: HttpRequest) => Promise<HttpResponse>
export interface Middleware {
  /** May answer with an HttpResponse or a web Response (made into an HttpResponse for the middleware before it). */
  handle(request: HttpRequest, next: Next, ...parameters: string[]): Promise<HttpResponse | Response>
  terminate?(request: HttpRequest, response: HttpResponse): Promise<void>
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
  /** A web Request in, a web Response out: the edge (Bun, app.handle(), tests). */
  handle(request: Request): Promise<Response>
  /**
   * A request source in, Oriel's response out: what the Node server calls. A kernel without it (one written before it
   * existed) gets handle() with the source's web Request instead.
   */
  handleSource?(source: RequestSource): Promise<HttpResponse>
  /** Runs the terminable middleware for a request handle() or handleSource() answered. */
  terminate?(request: Request | RequestSource, response: Response | HttpResponse): Promise<void>
}
export const HttpKernel = token<HttpKernel>('Http.Kernel')

export interface ResponseFactory {
  make(content?: BodyInit | null, status?: number, headers?: HeadersInit): HttpResponse
  json(data: unknown, status?: number, headers?: HeadersInit): HttpResponse
  noContent(status?: number): HttpResponse
  /** Renders the view into an HTML response. */
  view(name: string, data?: Record<string, unknown>, status?: number, headers?: HeadersInit): Promise<HttpResponse>
  download(path: string, name?: string, headers?: HeadersInit): Promise<HttpResponse>
  /** Sends the file inline, for the browser to show (download() sends it as an attachment). */
  file(path: string, headers?: HeadersInit): Promise<HttpResponse>
  stream(body: ReadableStream, status?: number, headers?: HeadersInit): HttpResponse
}
export const ResponseFactory = token<ResponseFactory>('Http.ResponseFactory')
