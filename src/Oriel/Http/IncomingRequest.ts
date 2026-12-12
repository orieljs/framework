import {
  AuthFactory,
  CurrentRoute,
  Session,
  VALIDATED_INPUT,
  CACHE_HEADERS,
  type CacheHeadersRecord,
  ValidationFactory,
  type HttpRequest,
  type RequestSource,
  type InferValidatedType,
  type Rules,
  type UploadedFile,
} from '@orieljs/contracts'
import { currentContainer, inject } from '@orieljs/container'
import { Arr, Str, ValidatedInput, type Stringable } from '@orieljs/support'
import { exceedsJsonDepth, readBody } from './body'
import { HttpException, HttpServerError } from './errors'
import { webSource, WEB_REQUEST } from './webSource'
import { FormUploadedFile } from './FormUploadedFile'
import { fromEntries, isBlank, isPlainObject, mergeRecursive, sanitize, transformLeaves } from './input'

type Tree = Record<string, unknown>

export interface IncomingRequestOptions {
  /** Proxy addresses whose X-Forwarded-* headers are believed: exact IPs, IPv4 CIDRs, or '*'. */
  trustedProxies?: readonly string[]
  /** Largest request body in bytes before a 413 (config http.max_body_size); null is unlimited. Default 8 MB. */
  maxBodySize?: number | null
  /** Deepest nesting of objects and arrays in a JSON body before a 400 (config http.max_json_depth); null is unlimited. Default 512. */
  maxJsonDepth?: number | null
}

const TRUE_VALUES = new Set(['1', 'true', 'on', 'yes'])

const normalizeIp = (ip: string): string => ip.trim().replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i, '$1')

function ipv4ToNumber(ip: string): number | undefined {
  const parts = ip.split('.')
  if (parts.length !== 4 || parts.some((part) => !/^\d{1,3}$/.test(part) || Number(part) > 255)) return undefined
  return parts.reduce((total, part) => total * 256 + Number(part), 0)
}

/** Exact match, IPv4 CIDR ('10.0.0.0/8') or '*'. */
export function ipMatches(ip: string, patterns: readonly string[]): boolean {
  const address = normalizeIp(ip)
  return patterns.some((pattern) => {
    if (pattern === '*') return true
    if (!pattern.includes('/')) return normalizeIp(pattern) === address
    const [range, bits] = pattern.split('/') as [string, string]
    const base = ipv4ToNumber(range)
    const value = ipv4ToNumber(address)
    const size = Number(bits)
    if (base === undefined || value === undefined || !(size >= 0 && size <= 32)) return false
    const mask = size === 0 ? 0 : (~0 << (32 - size)) >>> 0
    return ((base & mask) >>> 0) === ((value & mask) >>> 0)
  })
}

/**
 * The HttpRequest implementation (Laravel's Illuminate\Http\Request). The kernel calls load() once, before any
 * middleware, so every accessor below is synchronous.
 *
 * `http.max_body_size` applies to the bodies this class parses (JSON, urlencoded and multipart). A handler that reads
 * `request.raw` directly bypasses it and must enforce its own limit.
 */
export class IncomingRequest implements HttpRequest {
  readonly #url: URL
  readonly #trustedProxies: readonly string[]
  readonly #maxBodySize: number | null
  readonly #maxJsonDepth: number | null
  #query: Tree
  #body: Tree = {}
  #files: Tree = {}
  #content = ''
  #method: string
  #cookies: Record<string, string> | undefined
  #loading: Promise<this> | undefined
  #inputError: unknown
  #userResolver: ((guard?: string) => unknown) | undefined
  /** What the last validate() returned (a FormRequest's writes it too), for safe(). */
  [VALIDATED_INPUT]?: object
  /** What `cache.headers` wrote on this request's response (SetCacheHeaders writes it, the kernel reads it). */
  [CACHE_HEADERS]?: CacheHeadersRecord

  /** Where the request came from: Node's request through the server, or a web Request. */
  readonly source: RequestSource
  #raw: Request | undefined
  /** The body load() read, kept so a web Request made afterwards (raw) can still be read. */
  #bodyBytes: Uint8Array | undefined

  /** A source (the Node server's), or a web Request (Bun, app.handle(), tests). */
  constructor(input: RequestSource | Request, options: IncomingRequestOptions = {}) {
    const source = input instanceof Request ? webSource(input) : input
    this.source = source
    // Concatenate rather than resolve: a target such as '//evil.com/x' must stay on this host, not become evil.com.
    const target = source.target.startsWith('/') ? source.target : `/${source.target}`
    this.#url = new URL(`${source.scheme}://${source.host ?? 'localhost'}${target}`)
    this.#trustedProxies = options.trustedProxies ?? []
    this.#maxBodySize = options.maxBodySize === undefined ? 8 * 1024 * 1024 : options.maxBodySize
    this.#maxJsonDepth = options.maxJsonDepth === undefined ? 512 : options.maxJsonDepth
    try {
      this.#query = fromEntries(this.#url.searchParams.entries())
    } catch (error) {
      // Kept for load(), so the request can still be built and the error rendered with it.
      this.#query = {}
      this.#inputError = error
    }
    this.#method = source.method.toUpperCase()
  }

  /**
   * The request as a web Request, made the first time it's read. When load() read the body, one made with those bytes
   * and the request's signal, on every source (the body is taken, so reading it here neither waits nor fails);
   * otherwise a web source's own request, or one made from the source.
   */
  get raw(): Request {
    if (this.#raw !== undefined) return this.#raw
    if (this.#bodyBytes !== undefined) {
      this.#raw = new Request(this.#url, {
        method: this.source.method,
        headers: [...this.source.headers()],
        body: this.#bodyBytes as Uint8Array<ArrayBuffer>,
        signal: this.source.signal(),
      })
    } else this.#raw = (this.source as { [WEB_REQUEST]?: Request })[WEB_REQUEST] ?? this.source.toWeb()
    return this.#raw
  }

  /** Reads and parses the body (JSON, urlencoded or multipart) once, then applies method spoofing. */
  load(): Promise<this> {
    return (this.#loading ??= this.#load())
  }

  async #load(): Promise<this> {
    if (this.#inputError !== undefined) throw this.#inputError
    const method = this.source.method.toUpperCase()
    const type = (this.source.header('content-type') ?? '').toLowerCase()
    const isJson = type.includes('/json') || type.includes('+json')
    const isUrlencoded = type.startsWith('application/x-www-form-urlencoded')
    const isMultipart = type.startsWith('multipart/form-data')
    // A body of another type is left unread, for request.raw (or a stream of the app's) to be its one reader.
    const body = method !== 'GET' && method !== 'HEAD' && (isJson || isUrlencoded || isMultipart) ? this.source.body() : null
    if (body !== null) {
      // Size (413) and depth (400) errors must reach the caller; only a malformed body reads as empty input, as in Laravel.
      const bytes = await readBody(body, this.source.header('content-length'), this.#maxBodySize)
      this.#bodyBytes = bytes
      if (isJson && this.#maxJsonDepth !== null && exceedsJsonDepth(new TextDecoder().decode(bytes), this.#maxJsonDepth)) {
        throw new HttpException(400, 'The request body is nested too deeply.')
      }
      try {
        if (isJson) {
          this.#content = new TextDecoder().decode(bytes)
          this.#body = this.#parseJson(this.#content)
        } else if (isUrlencoded) {
          this.#content = new TextDecoder().decode(bytes)
          this.#body = fromEntries(new URLSearchParams(this.#content).entries())
        } else {
          await this.#parseForm(await new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { 'content-type': this.source.header('content-type') ?? '' } }).formData())
        }
      } catch (error) {
        // A malformed body reads as empty input, as in Laravel; input nested too deeply is a 400.
        if (error instanceof HttpException) throw error
      }
    }
    if (method === 'POST') {
      const override =
        this.source.header('x-http-method-override') ?? this.#string(this.#body._method) ?? this.#string(this.#query._method)
      const spoofed = override?.toUpperCase()
      if (spoofed !== undefined && /^[A-Z]+$/.test(spoofed) && !['GET', 'HEAD', 'CONNECT', 'TRACE'].includes(spoofed)) {
        this.#method = spoofed
      }
    }
    return this
  }

  #parseJson(text: string): Tree {
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      return {}
    }
    if (Array.isArray(parsed)) return sanitize({ ...parsed }) as Tree
    return isPlainObject(parsed) ? (sanitize(parsed) as Tree) : {}
  }

  async #parseForm(form: FormData): Promise<void> {
    const fields: Array<[string, unknown]> = []
    const files: Array<[string, unknown]> = []
    for (const [name, value] of form.entries()) {
      if (typeof value === 'string') fields.push([name, value])
      // A file input left empty arrives as filename="" with no bytes (PHP's UPLOAD_ERR_NO_FILE).
      else if (!((value.name ?? '') === '' && value.size === 0)) files.push([name, await FormUploadedFile.fromFile(value)])
    }
    this.#body = fromEntries(fields)
    this.#files = fromEntries(files)
  }

  #string(value: unknown): string | undefined {
    return typeof value === 'string' && value !== '' ? value : undefined
  }

  method(): string {
    return this.#method
  }

  isMethod(method: string): boolean {
    return this.#method === method.toUpperCase()
  }

  /** The scheme and host, honouring X-Forwarded-Proto/Host from trusted proxies. */
  root(): string {
    const trusted = this.#fromTrustedProxy()
    const proto = trusted ? this.source.header('x-forwarded-proto')?.split(',')[0]?.trim() : undefined
    const host = trusted ? this.source.header('x-forwarded-host')?.split(',')[0]?.trim() : undefined
    const scheme = proto === 'https' || proto === 'http' ? proto : this.#url.protocol.slice(0, -1)
    return `${scheme}://${host !== undefined && host !== '' ? host : this.#url.host}`
  }

  /** The URL without the query string or a trailing slash. */
  url(): string {
    return `${this.root()}${this.#url.pathname}`.replace(/\/+$/, '')
  }

  fullUrl(): string {
    return this.#url.search === '' ? this.url() : `${this.url()}${this.#url.search}`
  }

  /** 'posts/1', or '/' for the root. */
  path(): string {
    const trimmed = this.#url.pathname.replace(/^\/+|\/+$/g, '')
    return trimmed === '' ? '/' : trimmed
  }

  decodedPath(): string {
    try {
      return decodeURIComponent(this.path())
    } catch {
      return this.path()
    }
  }

  secure(): boolean {
    return this.root().startsWith('https:')
  }

  /** request.is('admin/*'): wildcard match against the decoded path. */
  is(...patterns: string[]): boolean {
    const path = this.decodedPath()
    return patterns.some((pattern) => {
      const trimmed = pattern.replace(/^\/+|\/+$/g, '')
      return Str.is(trimmed === '' ? '/' : trimmed, path)
    })
  }

  routeIs(...names: string[]): boolean {
    const name = this.#currentRoute()?.route.getName()
    return name !== undefined && names.some((pattern) => Str.is(pattern, name))
  }

  header(name: string): string | undefined
  header(name: string, defaultValue: string): string
  header(name: string, defaultValue?: string): string | undefined {
    return this.source.header(name) ?? defaultValue
  }

  bearerToken(): string | undefined {
    const header = this.header('authorization', '')
    const position = header.toLowerCase().lastIndexOf('bearer ')
    if (position === -1) return undefined
    const token = header.slice(position + 7).split(',')[0]!.trim()
    return token === '' ? undefined : token
  }

  userAgent(): string | undefined {
    return this.header('user-agent')
  }

  /** The socket address, or the right-most untrusted X-Forwarded-For entry when the socket is a trusted proxy. */
  ip(): string | undefined {
    const socket = this.source.clientAddress()
    if (socket === undefined) return undefined
    const address = normalizeIp(socket)
    if (!this.#fromTrustedProxy()) return address
    const chain = (this.source.header('x-forwarded-for') ?? '')
      .split(',')
      .map((entry) => normalizeIp(entry))
      .filter((entry) => entry !== '')
    for (let i = chain.length - 1; i >= 0; i--) if (!ipMatches(chain[i]!, this.#trustedProxies)) return chain[i]
    return chain[0] ?? address
  }

  #fromTrustedProxy(): boolean {
    const socket = this.source.clientAddress()
    return socket !== undefined && this.#trustedProxies.length > 0 && ipMatches(socket, this.#trustedProxies)
  }

  ajax(): boolean {
    return this.header('x-requested-with') === 'XMLHttpRequest'
  }

  pjax(): boolean {
    return this.header('x-pjax') === 'true'
  }

  /** The first Accept type is JSON. */
  wantsJson(): boolean {
    const first = this.header('accept', '').split(',')[0]!.trim()
    return first.includes('/json') || first.includes('+json')
  }

  /** Laravel: (ajax and not pjax and accepts anything) or wantsJson. */
  expectsJson(): boolean {
    const first = this.header('accept', '').split(',')[0]!.split(';')[0]!.trim()
    const acceptsAny = first === '' || first === '*/*' || first === '*'
    return (this.ajax() && !this.pjax() && acceptsAny) || this.wantsJson()
  }

  /** The raw body text for JSON and urlencoded requests ('' otherwise; the raw stream stays unread for other types). */
  content(): string {
    return this.#content
  }

  query<T = unknown>(key?: string, defaultValue?: T): T {
    return Arr.get<T>(this.#query, key, defaultValue)
  }

  /** Body wins over the query string (PHP's $body + $query). Files are not input. */
  input<T = unknown>(key?: string, defaultValue?: T): T {
    return Arr.get<T>({ ...this.#query, ...this.#body }, key, defaultValue)
  }

  /** Input plus files (array_replace_recursive). */
  all(): Record<string, unknown> {
    return mergeRecursive({ ...this.#query, ...this.#body }, this.#files)
  }

  only(...keys: Array<string | string[]>): Record<string, unknown> {
    const all = this.all()
    const out: Tree = {}
    for (const key of keys.flat()) if (Arr.has(all, key)) Arr.set(out, key, Arr.get(all, key))
    return out
  }

  except(...keys: Array<string | string[]>): Record<string, unknown> {
    const all = structuredCloneInput(this.all())
    for (const key of keys.flat()) Arr.forget(all, key)
    return all
  }

  has(...keys: Array<string | string[]>): boolean {
    const all = this.all()
    return keys.flat().every((key) => Arr.has(all, key))
  }

  hasAny(...keys: Array<string | string[]>): boolean {
    const all = this.all()
    return keys.flat().some((key) => Arr.has(all, key))
  }

  missing(...keys: Array<string | string[]>): boolean {
    return !this.has(...keys)
  }

  filled(key: string): boolean {
    return !isBlank(Arr.get(this.all(), key))
  }

  /** Laravel's string(): the input as a Stringable (the default when it is missing or null): request().string('q').trim(). */
  string(key: string, defaultValue = ''): Stringable {
    const value = this.input<unknown>(key)
    return Str.of(value === undefined || value === null ? defaultValue : value)
  }

  /** Laravel's str(): string() under its short name. */
  str(key: string, defaultValue = ''): Stringable {
    return this.string(key, defaultValue)
  }

  /** PHP's FILTER_VALIDATE_BOOLEAN: '1', 'true', 'on', 'yes' (any case) and true are true. */
  boolean(key: string, defaultValue = false): boolean {
    const value = this.input<unknown>(key)
    if (value === undefined) return defaultValue
    if (typeof value === 'boolean') return value
    if (typeof value === 'number') return value === 1
    return typeof value === 'string' && TRUE_VALUES.has(value.trim().toLowerCase())
  }

  /** PHP's intval: leading digits, else 0. */
  integer(key: string, defaultValue = 0): number {
    const value = this.input<unknown>(key)
    if (value === undefined) return defaultValue
    if (typeof value === 'number') return Number.isFinite(value) ? Math.trunc(value) : 0
    if (typeof value === 'boolean') return value ? 1 : 0
    const parsed = Number.parseInt(String(value).trim(), 10)
    return Number.isNaN(parsed) ? 0 : parsed
  }

  /** Adds or replaces top-level body values. */
  merge(values: Record<string, unknown>): this {
    this.#body = { ...this.#body, ...(sanitize(values) as Tree) }
    return this
  }

  /** Rewrites every scalar in the query and the body (TrimStrings and ConvertEmptyStringsToNull use this). */
  transformInput(transform: (key: string, value: unknown) => unknown): this {
    this.#query = transformLeaves(this.#query, transform)
    this.#body = transformLeaves(this.#body, transform)
    return this
  }

  file(key: string): UploadedFile | undefined {
    const value = Arr.get<unknown>(this.#files, key)
    return value instanceof FormUploadedFile ? value : undefined
  }

  hasFile(key: string): boolean {
    const value = Arr.get<unknown>(this.#files, key)
    return value instanceof FormUploadedFile || (Array.isArray(value) && value.some((item) => item instanceof FormUploadedFile))
  }

  allFiles(): Record<string, unknown> {
    return { ...this.#files }
  }

  cookie(name: string): string | undefined {
    return this.cookies()[name]
  }

  cookies(): Record<string, string> {
    if (this.#cookies === undefined) {
      const cookies: Record<string, string> = {}
      for (const part of (this.source.header('cookie') ?? '').split(';')) {
        const index = part.indexOf('=')
        if (index === -1) continue
        const name = part.slice(0, index).trim()
        if (name === '' || Object.hasOwn(cookies, name)) continue
        let value = part.slice(index + 1).trim()
        if (value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1)
        try {
          cookies[name] = decodeURIComponent(value)
        } catch {
          cookies[name] = value
        }
      }
      this.#cookies = cookies
    }
    return { ...this.#cookies }
  }

  /** Replaces the parsed cookies (EncryptCookies calls this after decrypting). */
  setCookies(cookies: Record<string, string>): void {
    this.#cookies = { ...cookies }
  }

  /** One route parameter (after model binding), or all of them. */
  route<T = unknown>(key?: string): T {
    const parameters = this.#currentRoute()?.parameters ?? {}
    return (key === undefined ? { ...parameters } : parameters[key]) as T
  }

  session(): Session {
    return inject(Session)
  }

  /**
   * The signed-in user, through the resolver Auth sets, else the current scope's guard (the default, or `guard`).
   * The guard keeps the user it found, so it is looked up once per request. Undefined for a guest or without auth.
   */
  async user<T = unknown>(guard?: string): Promise<T | undefined> {
    if (this.#userResolver !== undefined) return (await this.#userResolver(guard)) as T | undefined
    const container = currentContainer()
    if (container === undefined || !container.bound(AuthFactory)) return undefined
    return (await container.make(AuthFactory).guard(guard).user()) as T | undefined
  }

  setUserResolver(resolver: (guard?: string) => unknown): void {
    this.#userResolver = resolver
  }

  /**
   * Validates all() through the ValidationFactory; throws its Validation error on failure. The data is typed from the
   * rules: `validate({ title: 'required|string' })` is `{ title: string }`.
   */
  validate<const R extends Rules>(
    rules: R,
    messages?: Record<string, string>,
    attributes?: Record<string, string>,
  ): Promise<InferValidatedType<R>> {
    return inject(ValidationFactory)
      .make(this.all(), rules, messages, attributes)
      .validated<InferValidatedType<R>>()
      .then((data) => {
        this[VALIDATED_INPUT] = data
        return data
      })
  }

  /** What the last validate() (this one, or a FormRequest's) returned, as a ValidatedInput; throws before any. */
  safe<T extends object = Record<string, unknown>>(): ValidatedInput<T> {
    const data = this[VALIDATED_INPUT]
    if (data === undefined) throw new HttpServerError('safe() reads what validate() returned: validate the request first.')
    return new ValidatedInput(data as T)
  }

  #currentRoute() {
    const container = currentContainer()
    return container?.bound(CurrentRoute) ? container.make(CurrentRoute) : undefined
  }
}

/** A copy deep enough for except() to forget nested keys without touching the request. */
function structuredCloneInput(tree: Tree): Tree {
  const out: Tree = {}
  for (const [key, value] of Object.entries(tree)) {
    out[key] = isPlainObject(value) ? structuredCloneInput(value) : Array.isArray(value) ? [...value] : value
  }
  return out
}
