import {
  AuthFactory,
  CookieJar,
  ConfigRepository,
  Encrypter,
  ExceptionHandler,
  HttpKernel,
  HttpRequest,
  Session,
  ViewFactory,
  type Application,
  type Authenticatable,
  type Class,
  type Container,
} from '@orieljs/contracts'
import { IncomingRequest } from '@orieljs/http'
import { fail } from '../assert'
import { clonePlain } from '../environment'
import { TestResponse, type ResponseContext } from '../TestResponse'
import { cookieHeader, decryptCookie, encryptCookie, isExpired, responseCookies } from './cookies'
import { actingAsAuthFactory, recordingExceptionHandler, recordingViewFactory } from './recorders'

export type RequestData = Record<string, unknown>

export interface RequestOptions {
  data?: RequestData
  headers?: Record<string, string>
  /** Send data as a JSON body (the *Json methods). */
  json?: boolean
}

/** The address Http's request.ip() reads for requests that didn't come through a server (the Http/Routing protocol). */
const CLIENT_ADDRESS = Symbol.for('oriel:http.client-address')
const MAX_REDIRECTS = 20

/**
 * Laravel's MakesHttpRequests state for one test: default headers, cookies, the session carried between
 * requests, actingAs users and options, plus the dispatch itself.
 */
export class HttpClient {
  readonly headers: Record<string, string> = {}
  /** Cookies to encrypt on send (withCookie) and to send as-is (withUnencryptedCookie, or captured from responses). */
  readonly cookies = new Map<string, { value: string; encrypt: boolean }>()
  /** actingAs() users by guard name (undefined = the default guard). */
  readonly users = new Map<string | undefined, Authenticatable>()
  followRedirects = false
  handleExceptions = true
  /** The guard actingAs(user, guard) made the default. */
  defaultGuard: string | undefined
  /** Session attributes carried from one request to the next (Laravel keeps one session store per test). */
  session: Record<string, unknown> | undefined
  /**
   * withSession() and flushSession() since the last started session: applied to the stored session (the one the
   * session cookie points to) once the next request starts it, so they win over what it holds, as in Laravel.
   */
  sessionChanges: Array<(session: Session) => void> = []
  /** from(url): the session's previous URL for the next request only (Laravel sets it once). */
  previousUrl: string | undefined
  /** Requests whose actingAs users reached the guards (the AuthFactory they went through). */
  private readonly actingAsApplied = new WeakMap<ResponseContext, AuthFactory>()

  constructor(protected readonly app: Application) {}

  async request(method: string, uri: string, options: RequestOptions = {}): Promise<TestResponse> {
    let response = await this.send(this.buildRequest(method, uri, options))
    if (!this.followRedirects) return response
    for (let hops = 0; isRedirect(response.status); hops++) {
      if (hops >= MAX_REDIRECTS) fail(`Too many redirects (more than ${MAX_REDIRECTS}), last location [${response.headers.get('Location')}].`)
      response = await this.send(this.buildRequest('GET', response.headers.get('Location') ?? '/', {}))
    }
    return response
  }

  /** Runs `fn` in a scope prepared like a request's (carried session, actingAs users), e.g. for assertAuthenticated(). */
  async inScope<T>(fn: (scope: Container) => T | Promise<T>): Promise<T> {
    await this.app.boot()
    const scope = this.app.createScope()
    return scope.run(async () => {
      await this.beforeRequest(scope, {})
      return fn(scope)
    })
  }

  /**
   * Runs `run` in a request scope like this client's requests have (a request for `method uri` bound, the carried
   * session, actingAs users), then carries the session and the users on, as after a request. Live.test() runs its
   * mount and updates through it.
   */
  async withinRequest<T>(run: () => Promise<T>, method = 'GET', uri = '/'): Promise<T> {
    await this.app.boot()
    const request = this.buildRequest(method, uri, {})
    setClientAddress(request, '127.0.0.1')
    const scope = this.app.createScope()
    const context: ResponseContext = { request, app: this.app, client: this }
    const result = await scope.run(async () => {
      this.beforeRequest(scope, context)
      // No StartSession runs here, so the pending withSession()/flushSession() changes apply now, not on a later request.
      if (context.session !== undefined) this.applyPending(context.session)
      const incoming = new IncomingRequest(request)
      incoming.setCookies(this.plainCookies())
      scope.instance(HttpRequest, incoming)
      // As the auth middleware does: the guard has the session's (or actingAs) user before the component runs. An
      // app whose guard can't be built (no user provider) has nobody to find, as before.
      if (scope.bound(AuthFactory)) {
        try {
          await scope.make(AuthFactory).guard().check()
        } catch {
          // Auth calls in the component, await request().user() among them, report the configuration error.
        }
      }
      const result = await run()
      // As a browser keeps a response's cookies, so later requests and Live tests send them.
      if (scope.bound(CookieJar)) {
        for (const cookie of scope.make(CookieJar).queued()) {
          if (cookie.minutes < 0) this.cookies.delete(cookie.name)
          else this.cookies.set(cookie.name, { value: cookie.value, encrypt: true })
        }
      }
      // As `auth.session` does after a request: a password the component changed doesn't sign this session out next time.
      if (scope.bound(AuthFactory)) {
        try {
          ;(scope.make(AuthFactory).guard() as { keepPasswordHash?(): void }).keepPasswordHash?.()
        } catch {
          // The same guard that can't be built above; it has been reported to whoever asked for it.
        }
      }
      return result
    })
    await scope.run(() => this.afterRequest(scope, context))
    // A real request's StartSession reads what an earlier request stored over the carried session, so what this scope did
    // to the session is applied after that read, as withSession() is.
    if (context.session !== undefined) {
      const carried = clonePlain(context.session.all())
      this.sessionChanges.splice(0, Infinity, (session) => {
        session.flush()
        session.put(clonePlain(carried))
      })
    }
    return result
  }

  /** Runs the request through the app's real HttpKernel, in a request scope this client owns. */
  protected async send(request: Request): Promise<TestResponse> {
    const app = this.app
    await app.boot()
    setClientAddress(request, '127.0.0.1')
    const scope = app.createScope()
    const context: ResponseContext = { request, app, client: this }
    const response = await scope.run(async () => {
      await this.beforeRequest(scope, context)
      this.previousUrl = undefined
      return scope.make(HttpKernel).handle(request)
    })
    await scope.run(() => this.afterRequest(scope, context))
    this.rememberCookies(response)
    await app.make(HttpKernel).terminate?.(request, response)
    if (!this.handleExceptions && context.exception !== undefined) throw context.exception
    return TestResponse.from(response, context)
  }

  /** Prepares the request scope: recorders, the carried session and actingAs users. */
  protected beforeRequest(scope: Container, context: ResponseContext): void {
    const views: NonNullable<ResponseContext['views']> = (context.views = [])
    if (this.app.bound(ViewFactory)) scope.instance(ViewFactory, recordingViewFactory(this.app.make(ViewFactory), views))
    if (this.app.bound(ExceptionHandler)) {
      scope.instance(ExceptionHandler, recordingExceptionHandler(this.app.make(ExceptionHandler), (error) => (context.exception = error)))
    }
    const session = this.scopeSession(scope)
    if (session !== undefined) {
      if (this.session !== undefined) session.put(clonePlain(this.session))
      if (this.sessionChanges.length > 0) this.applyOnStart(session)
      if (this.previousUrl !== undefined) session.setPreviousUrl(this.previousUrl)
      context.session = session
    }
    if ((this.users.size > 0 || this.defaultGuard !== undefined) && this.app.bound(AuthFactory)) {
      const auth = this.app.make(AuthFactory)
      const acting = actingAsAuthFactory(auth, this.users, this.defaultGuard, () => {
        this.actingAsApplied.set(context, auth)
      })
      scope.instance(AuthFactory, acting)
      // Auth also binds its AuthManager class to the same singleton, so inject(AuthManager) must see the users too.
      const manager: unknown = auth.constructor
      if (typeof manager === 'function' && manager !== Object && this.app.bound(manager as Class<AuthFactory>)) {
        scope.instance(manager as Class<AuthFactory>, acting)
      }
    }
  }

  /** Keeps the session for the next request, like Laravel's per-test session store, and the guards' users. */
  protected async afterRequest(_scope: Container, context: ResponseContext): Promise<void> {
    if (context.session !== undefined) this.session = clonePlain(context.session.all())
    const auth = this.actingAsApplied.get(context)
    if (auth !== undefined) await this.syncActingAs(auth)
  }

  /**
   * Laravel's actingAs() sets the user on the guard once, so a logout (or a login as someone else) in the
   * request sticks. Reads each actingAs guard back and forgets or replaces its user to match.
   */
  protected async syncActingAs(auth: AuthFactory): Promise<void> {
    for (const guard of [...this.users.keys()]) {
      const user = await auth.guard(guard).user()
      if (user === undefined) this.users.delete(guard)
      else this.users.set(guard, user)
    }
  }

  /** Applies the pending withSession()/flushSession() changes once the session has loaded what it stored. */
  protected applyOnStart(session: Session): void {
    const start = session.start.bind(session)
    session.start = async () => {
      await start()
      this.applyPending(session)
    }
  }

  /** Applies the pending withSession()/flushSession() changes to the session, once. */
  protected applyPending(session: Session): void {
    if (this.sessionChanges.length === 0) return
    for (const change of this.sessionChanges.splice(0)) change(session)
    if (!session.has('_token')) session.regenerateToken()
  }

  /** The request's (scoped) Session, created now so the carried attributes are in place before StartSession. */
  protected scopeSession(scope: Container): Session | undefined {
    if (!scope.bound(Session)) return undefined
    try {
      return scope.make(Session)
    } catch {
      return undefined
    }
  }

  buildRequest(method: string, uri: string, options: RequestOptions): Request {
    const verb = method.toUpperCase()
    const url = new URL(uri, this.baseUrl())
    const headers = new Headers({ ...this.headers, ...options.headers })
    let body: string | FormData | URLSearchParams | undefined
    const data = options.data ?? {}

    if (verb === 'GET' || verb === 'HEAD') {
      for (const [key, value] of flatten(data)) if (typeof value === 'string') url.searchParams.append(key, value)
    } else if (options.json) {
      body = JSON.stringify(data)
    } else if (Object.keys(data).length > 0) {
      const fields = flatten(data)
      if (fields.some(([, value]) => typeof value !== 'string')) {
        const form = new FormData()
        for (const [key, value] of fields) form.append(key, value)
        body = form
      } else {
        body = new URLSearchParams(fields as Array<[string, string]>)
      }
    }
    if (options.json) {
      if (body !== undefined) headers.set('Content-Type', 'application/json')
      headers.set('Accept', 'application/json')
    }
    const cookies = this.cookieHeader()
    if (cookies !== '') headers.set('Cookie', cookies)
    return new Request(url, { method: verb, headers, body })
  }

  protected baseUrl(): string {
    const configured = this.app.bound(ConfigRepository) ? this.app.make(ConfigRepository).get<unknown>('app.url') : undefined
    return typeof configured === 'string' && configured !== '' ? configured : 'http://localhost'
  }

  /** The cookies as EncryptCookies would leave them, since no middleware runs for a Live test. */
  protected plainCookies(): Record<string, string> {
    const plain: Record<string, string> = {}
    for (const [name, { value, encrypt }] of this.cookies) {
      plain[name] = encrypt ? value : (this.decrypted(name, value) ?? value)
    }
    return plain
  }

  /** A cookie kept from a response is as it was sent: encrypted, unless the app excepts it. */
  protected decrypted(name: string, value: string): string | undefined {
    try {
      return this.app.bound(Encrypter) ? decryptCookie(this.app.make(Encrypter), name, value) : undefined
    } catch {
      return undefined
    }
  }

  protected cookieHeader(): string {
    // Only when a cookie needs it: a page that uses no cookies works without APP_KEY, in a test as in production.
    const needsKey = [...this.cookies.values()].some(({ encrypt }) => encrypt)
    const encrypter = needsKey && this.app.bound(Encrypter) ? this.app.make(Encrypter) : undefined
    const values = new Map<string, string>()
    for (const [name, { value, encrypt }] of this.cookies) {
      values.set(name, encrypt && encrypter !== undefined ? encryptCookie(encrypter, name, value) : value)
    }
    return cookieHeader(values)
  }

  /** Like a browser: cookies the app sets are sent back on later requests in the same test; deleted ones are dropped. */
  protected rememberCookies(response: Response): void {
    for (const cookie of responseCookies(response)) {
      if (isExpired(cookie)) this.cookies.delete(cookie.name)
      else this.cookies.set(cookie.name, { value: cookie.value, encrypt: false })
    }
  }
}

function isRedirect(status: number): boolean {
  return status >= 300 && status < 400 && status !== 304
}

function setClientAddress(request: Request, address: string): void {
  const g = globalThis as unknown as Record<symbol, WeakMap<Request, string> | undefined>
  ;(g[CLIENT_ADDRESS] ??= new WeakMap<Request, string>()).set(request, address)
}

/** `{ user: { name: 'a' }, tags: ['x'] }` → `user[name]=a`, `tags[0]=x` (the PHP bracket form Http parses). */
export function flatten(data: RequestData, prefix = ''): Array<[string, string | Blob]> {
  const out: Array<[string, string | Blob]> = []
  for (const [key, value] of Object.entries(data)) {
    const name = prefix === '' ? key : `${prefix}[${key}]`
    if (value === undefined) continue
    if (value === null) out.push([name, ''])
    else if (value instanceof Blob) out.push([name, value])
    else if (value instanceof Date) out.push([name, value.toISOString()])
    else if (typeof value === 'object') out.push(...flatten(value as RequestData, name))
    else if (typeof value === 'boolean') out.push([name, value ? '1' : '0'])
    else out.push([name, String(value as string | number | bigint)])
  }
  return out
}
