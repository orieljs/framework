import {
  CACHE_HEADERS,
  ConfigRepository,
  CurrentRoute,
  ExceptionHandler,
  HttpRequest,
  PipelineFactory,
  Router,
  type Application,
  type Container,
  type HttpKernel,
  type Middleware,
  type MiddlewareClass,
  type RequestSource,
  type ResponseContent,
} from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { HttpResponse } from '@orieljs/support'
import { withoutCacheHeaders } from './cacheHeaders'
import { HttpServerError } from './errors'
import { IncomingRequest } from './IncomingRequest'
import { ConvertEmptyStringsToNull } from './middleware/ConvertEmptyStringsToNull'
import { addCorsHeaders, HandleCors } from './middleware/HandleCors'
import { PreventRequestsDuringMaintenance } from './middleware/PreventRequestsDuringMaintenance'
import { TrimStrings } from './middleware/TrimStrings'
import { webSource } from './webSource'

interface RequestState {
  readonly scope: Container
  readonly request: IncomingRequest
  readonly middleware: Middleware[]
}

/** The plain-text 500 the kernel falls back to. Exported so the server adapters can reuse it. */
export const plainServerError = (): HttpResponse =>
  new HttpResponse('Server Error', { status: 500, headers: { 'content-type': 'text/plain; charset=utf-8' } })

/** The 400 for a request whose address can't be read, as the Node server answered it before the kernel. */
const badRequest = (): HttpResponse => new HttpResponse('Bad Request', { status: 400, headers: { 'content-type': 'text/plain; charset=utf-8' } })

/** The error new URL() throws for an address it can't read. */
const isUnreadableAddress = (error: unknown): boolean => error instanceof TypeError && (error as { code?: unknown }).code === 'ERR_INVALID_URL'

/** A body's length when it's known without reading it: text, bytes, a file; undefined for a stream. */
/**
 * The responses requests were answered with. One answered again (an app kept it in a variable) is refused: its headers
 * are changed in place as it goes out (cookies, session), so a second visitor would get the first one's.
 */
const ANSWERED = new WeakSet<HttpResponse>()

/** Statuses a response has no body with, so no Content-Type is added for one. */
const NO_BODY = new Set([204, 205, 304])

function byteLength(content: ResponseContent): number | undefined {
  if (typeof content === 'string') return Buffer.byteLength(content)
  if (content instanceof Uint8Array) return content.byteLength
  if (content === null || content instanceof ReadableStream) return undefined
  return content.start === undefined ? content.size : (content.end ?? content.size - 1) - content.start + 1
}

/** A middleware's or handler's answer as an HttpResponse: a web Response is turned into one, once. */
const own = (response: HttpResponse | Response): HttpResponse => (response instanceof HttpResponse ? response : HttpResponse.from(response))

/**
 * Laravel's Http Kernel: wraps the raw Request, binds it in the request scope, loads the body, then sends it through
 * the global middleware to the router. Every stage renders its own errors through the ExceptionHandler.
 */
export class Kernel implements HttpKernel {
  #middleware: MiddlewareClass[] = [HandleCors, PreventRequestsDuringMaintenance, TrimStrings, ConvertEmptyStringsToNull]
  /** Each request's state for terminate(), by its source (and by its web Request, for handle()). */
  readonly #requests = new WeakMap<object, RequestState>()

  constructor(protected readonly app: Application) {}

  getGlobalMiddleware(): MiddlewareClass[] {
    return [...this.#middleware]
  }

  setGlobalMiddleware(middleware: MiddlewareClass[]): this {
    this.#middleware = [...middleware]
    return this
  }

  appendMiddleware(...middleware: MiddlewareClass[]): this {
    for (const cls of middleware) if (!this.#middleware.includes(cls)) this.#middleware.push(cls)
    return this
  }

  prependMiddleware(...middleware: MiddlewareClass[]): this {
    for (const cls of [...middleware].reverse()) if (!this.#middleware.includes(cls)) this.#middleware.unshift(cls)
    return this
  }

  removeMiddleware(...middleware: MiddlewareClass[]): this {
    this.#middleware = this.#middleware.filter((cls) => !middleware.includes(cls))
    return this
  }

  hasMiddleware(middleware: MiddlewareClass): boolean {
    return this.#middleware.includes(middleware)
  }

  /** A web Request in, a web Response out (Bun, app.handle(), tests). Runs as handleSource(). */
  async handle(raw: Request): Promise<Response> {
    const source = webSource(raw)
    const response = await this.#handleInScope(source)
    const state = this.#requests.get(source)
    if (state !== undefined) this.#requests.set(raw, state)
    return response.toWeb()
  }

  /**
   * Runs in the current request scope (Application.handle() opens one); called directly, it opens its own. A subclass
   * that overrides handle() (as an app's kernel could before handleSource() existed) has that run, with a web Request.
   */
  handleSource(source: RequestSource): Promise<HttpResponse> {
    if (this.handle !== Kernel.prototype.handle) return this.#throughHandle(source)
    return this.#handleInScope(source)
  }

  #handleInScope(source: RequestSource): Promise<HttpResponse> {
    const current = currentContainer()
    const scope = current !== undefined && current !== this.app ? current : this.app.createScope()
    return scope.run(() => this.#handle(source, scope))
  }

  async #throughHandle(source: RequestSource): Promise<HttpResponse> {
    const raw = source.toWeb()
    const response = await this.handle(raw)
    const state = this.#requests.get(raw)
    if (state !== undefined) this.#requests.set(source, state)
    return HttpResponse.from(response)
  }

  async #handle(source: RequestSource, scope: Container): Promise<HttpResponse> {
    let request: IncomingRequest | undefined
    let response: HttpResponse
    try {
      request = new IncomingRequest(source, {
        trustedProxies: this.#trustedProxies(),
        maxBodySize: this.#maxBodySize(),
        maxJsonDepth: this.#maxJsonDepth(),
      })
      scope.instance(HttpRequest, request)
      const state: RequestState = { scope, request, middleware: [] }
      this.#requests.set(source, state)
      await request.load()
      response = await this.#sendThroughGlobal(state)
      response = this.#dropCacheHeadersForCookies(request, response)
    } catch (error) {
      // A request whose address can't be read (a Host with a space) is a plain 400, before anything runs.
      if (request === undefined && isUnreadableAddress(error)) return badRequest()
      request ??= this.#bareRequest(scope, source)
      if (request !== undefined) {
        response = this.#withCors(request, await this.#renderLast(scope, request, error))
      } else {
        await this.#report(scope, error)
        response = plainServerError()
      }
    }
    if (ANSWERED.has(response)) {
      await this.#report(scope, new Error('A response object was returned for a second request. Make a new response for each request: its headers change as it goes out.'))
      response = plainServerError()
    }
    ANSWERED.add(response)
    // Text with no type says text/plain, as a web Response made from a string does (and toWeb() would).
    if (typeof response.content === 'string' && !NO_BODY.has(response.status) && !response.headers.has('content-type')) {
      response.headers.set('content-type', 'text/plain;charset=UTF-8')
    }
    // HEAD: same status and headers as GET, no body. A dropped stream is cancelled so what it held (a file) is released;
    // a file body was never opened.
    if (source.method.toUpperCase() === 'HEAD' && response.content !== null) {
      const length = byteLength(response.content)
      if (length !== undefined && !response.headers.has('content-length')) response.headers.set('content-length', String(length))
      if (response.content instanceof ReadableStream) await response.content.cancel().catch(() => undefined)
      response.content = null
    }
    return response
  }

  /** The request without options, for rendering an error raised while the real one was being built. */
  #bareRequest(scope: Container, source: RequestSource): IncomingRequest | undefined {
    try {
      const request = new IncomingRequest(source)
      scope.instance(HttpRequest, request)
      return request
    } catch {
      return undefined
    }
  }

  /** Runs terminate() on the global and route middleware (inside the request's scope), then Application.terminate(), inside the same scope, so terminating callbacks see the request's bindings. */
  async terminate(request: Request | RequestSource, answer: Response | HttpResponse): Promise<void> {
    const state = this.#requests.get(request)
    const response = own(answer)
    if (state !== undefined) {
      this.#requests.delete(request)
      this.#requests.delete(state.request.source)
      await state.scope.run(async () => {
        const route = state.scope.bound(CurrentRoute) ? state.scope.make(CurrentRoute).middleware : []
        for (const middleware of [...state.middleware, ...route]) {
          if (typeof middleware.terminate !== 'function') continue
          try {
            await middleware.terminate(state.request, response)
          } catch (error) {
            await this.#report(state.scope, error)
          }
        }
        await this.app.terminate()
      })
      return
    }
    await this.app.terminate()
  }

  /**
   * The CORS headers on an answer the global middleware never saw (an error raised while the request was read), while
   * HandleCors is one of them. It never throws: this is the last-resort path.
   */
  #withCors(request: HttpRequest, response: HttpResponse): HttpResponse {
    if (!this.#middleware.includes(HandleCors)) return response
    try {
      return addCorsHeaders(request, response)
    } catch {
      return response
    }
  }

  /** `cache.headers` promised to leave alone a response that sets a cookie: take back what it wrote when one was added later. */
  #dropCacheHeadersForCookies(request: IncomingRequest, response: HttpResponse): HttpResponse {
    const record = request[CACHE_HEADERS]
    return record !== undefined && response.headers.has('set-cookie') ? withoutCacheHeaders(response, record) : response
  }

  #sendThroughGlobal(state: RequestState): Promise<HttpResponse> {
    const { scope, request } = state
    const pipes = this.#middleware.map((cls) => {
      const instance = scope.make(cls)
      state.middleware.push(instance)
      return (passable: HttpRequest, next: (passable: HttpRequest) => Promise<unknown>) =>
        this.#guard(scope, passable, () => instance.handle(passable, next as (r: HttpRequest) => Promise<HttpResponse>))
    })
    return scope
      .make(PipelineFactory)
      .make<HttpRequest>()
      .send(request)
      .through(pipes)
      .then((passable) => this.#guard(scope, passable, () => this.#dispatch(scope, passable)))
  }

  #dispatch(scope: Container, request: HttpRequest): Promise<HttpResponse> {
    return scope.make(Router).dispatch(request)
  }

  /** Converts a Responsable result, and renders a thrown error at this stage (Laravel's Routing\Pipeline). */
  async #guard(scope: Container, request: HttpRequest, run: () => Promise<unknown>): Promise<HttpResponse> {
    try {
      const result = await run()
      if (result instanceof HttpResponse) return result
      if (result instanceof Response) return HttpResponse.from(result)
      const responsable = result as { toResponse?: (request: unknown) => Response | HttpResponse | Promise<Response | HttpResponse> } | null
      if (typeof responsable?.toResponse === 'function') return own(await responsable.toResponse(request))
      throw new HttpServerError('Middleware must return a Response.')
    } catch (error) {
      if (!scope.bound(ExceptionHandler)) throw error
      const handler = scope.make(ExceptionHandler)
      await handler.report(error)
      return own(await handler.render(request, error))
    }
  }

  /** Last resort: the handler failed or isn't bound. Never throws. */
  async #renderLast(scope: Container, request: HttpRequest, error: unknown): Promise<HttpResponse> {
    if (scope.bound(ExceptionHandler)) {
      try {
        const handler = scope.make(ExceptionHandler)
        await handler.report(error)
        return own(await handler.render(request, error))
      } catch (renderError) {
        console.error(renderError)
      }
    } else {
      console.error(error)
    }
    return plainServerError()
  }

  async #report(scope: Container, error: unknown): Promise<void> {
    try {
      if (scope.bound(ExceptionHandler)) await scope.make(ExceptionHandler).report(error)
      else console.error(error)
    } catch (reportError) {
      console.error(reportError)
    }
  }

  /** config('http.max_body_size'): bytes, or null for no limit. Anything else is a configuration error. */
  #maxBodySize(): number | null {
    if (!this.app.bound(ConfigRepository)) return 8 * 1024 * 1024
    const value = this.app.make(ConfigRepository).get<unknown>('http.max_body_size', 8 * 1024 * 1024)
    if (value === null) return null
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value
    throw new HttpServerError(
      `Invalid http.max_body_size ${JSON.stringify(value) ?? String(value)}: use a number of bytes (0 or more), or null for no limit.`,
    )
  }

  /** config('http.max_json_depth'): how deep a JSON body may nest, or null for no limit. */
  #maxJsonDepth(): number | null {
    if (!this.app.bound(ConfigRepository)) return 512
    const value = this.app.make(ConfigRepository).get<unknown>('http.max_json_depth', 512)
    if (value === null) return null
    if (typeof value === 'number' && Number.isInteger(value) && value >= 1) return value
    throw new HttpServerError(
      `Invalid http.max_json_depth ${JSON.stringify(value) ?? String(value)}: use a whole number (1 or more), or null for no limit.`,
    )
  }

  /** config('http.trusted_proxies'): an array, or a comma-separated string such as '*' or '10.0.0.0/8,::1'. */
  #trustedProxies(): string[] {
    if (!this.app.bound(ConfigRepository)) return []
    const value = this.app.make(ConfigRepository).get<unknown>('http.trusted_proxies', [])
    if (typeof value === 'string') return value.split(',').map((entry) => entry.trim()).filter((entry) => entry !== '')
    return Array.isArray(value) ? value.map(String) : []
  }
}
