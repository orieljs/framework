import { token } from './Container'
import type { Session } from './Session'
import type { Rules } from './Validation'

/** Web-standard body/headers init types, derived from the runtime's global Response/Headers (no DOM lib needed). */
export type BodyInit = ConstructorParameters<typeof Response>[0]
export type HeadersInit = ConstructorParameters<typeof Headers>[0]

export interface UploadedFile {
  readonly clientName: string
  readonly mimeType: string
  readonly size: number
  extension(): string
  arrayBuffer(): Promise<ArrayBuffer>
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
  /** The user resolved earlier by auth middleware. Undefined for guests. Use `await Auth.user()` to resolve lazily. */
  user<T = unknown>(guard?: string): T | undefined
  setUserResolver(resolver: (guard?: string) => unknown): void
  /** Validates this request's input via the ValidationFactory; throws a Validation OrielError (422) on failure. */
  validate<T = Record<string, unknown>>(
    rules: Rules,
    messages?: Record<string, string>,
    attributes?: Record<string, string>,
  ): Promise<T>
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
  alias(aliases: Record<string, MiddlewareClass>): this
  group(name: string, middleware: Array<MiddlewareClass | string>): this
  validateCsrfTokens(options: { except: string[] }): this
  redirectGuestsTo(url: string | ((request: HttpRequest) => string)): this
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
  download(path: string, name?: string, headers?: HeadersInit): Promise<Response>
  stream(body: ReadableStream, status?: number, headers?: HeadersInit): Response
}
export const ResponseFactory = token<ResponseFactory>('Http.ResponseFactory')
