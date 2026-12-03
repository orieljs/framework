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
} from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { withoutCacheHeaders } from './cacheHeaders'
import { HttpServerError } from './errors'
import { IncomingRequest } from './IncomingRequest'
import { ConvertEmptyStringsToNull } from './middleware/ConvertEmptyStringsToNull'
import { addCorsHeaders, HandleCors } from './middleware/HandleCors'
import { PreventRequestsDuringMaintenance } from './middleware/PreventRequestsDuringMaintenance'
import { TrimStrings } from './middleware/TrimStrings'

interface RequestState {
  readonly scope: Container
  readonly request: IncomingRequest
  readonly middleware: Middleware[]
}

/** The plain-text 500 the kernel falls back to. Exported so the server adapters can reuse it. */
export const plainServerError = (): Response =>
  new Response('Server Error', { status: 500, headers: { 'content-type': 'text/plain; charset=utf-8' } })

/**
 * Laravel's Http Kernel: wraps the raw Request, binds it in the request scope, loads the body, then sends it through
 * the global middleware to the router. Every stage renders its own errors through the ExceptionHandler.
 */
export class Kernel implements HttpKernel {
  #middleware: MiddlewareClass[] = [HandleCors, PreventRequestsDuringMaintenance, TrimStrings, ConvertEmptyStringsToNull]
  readonly #requests = new WeakMap<Request, RequestState>()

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

  /** Runs in the current request scope (Application.handle() opens one); called directly, it opens its own. */
  handle(raw: Request): Promise<Response> {
    const current = currentContainer()
    const scope = current !== undefined && current !== this.app ? current : this.app.createScope()
    return scope.run(() => this.#handle(raw, scope))
  }

  async #handle(raw: Request, scope: Container): Promise<Response> {
    let request: IncomingRequest | undefined
    let response: Response
    try {
      request = new IncomingRequest(raw, {
        trustedProxies: this.#trustedProxies(),
        maxBodySize: this.#maxBodySize(),
        maxJsonDepth: this.#maxJsonDepth(),
      })
      scope.instance(HttpRequest, request)
      const state: RequestState = { scope, request, middleware: [] }
      this.#requests.set(raw, state)
      await request.load()
      response = await this.#sendThroughGlobal(state)
      response = this.#dropCacheHeadersForCookies(request, response)
    } catch (error) {
      request ??= this.#bareRequest(scope, raw)
      if (request !== undefined) {
        response = this.#withCors(request, await this.#renderLast(scope, request, error))
      } else {
        await this.#report(scope, error)
        response = plainServerError()
      }
    }
    // HEAD: same status and headers as GET, no body. Cancel the dropped body so an open file stream is released.
    if (raw.method.toUpperCase() === 'HEAD' && response.body !== null) {
      await response.body.cancel().catch(() => undefined)
      response = new Response(null, { status: response.status, statusText: response.statusText, headers: response.headers })
    }
    return response
  }

  /** The request without options, for rendering an error raised while the real one was being built. */
  #bareRequest(scope: Container, raw: Request): IncomingRequest | undefined {
    try {
      const request = new IncomingRequest(raw)
      scope.instance(HttpRequest, request)
      return request
    } catch {
      return undefined
    }
  }

  /** Runs terminate() on the global and route middleware (inside the request's scope), then Application.terminate(), inside the same scope, so terminating callbacks see the request's bindings. */
  async terminate(raw: Request, response: Response): Promise<void> {
    const state = this.#requests.get(raw)
    if (state !== undefined) {
      this.#requests.delete(raw)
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
  #withCors(request: HttpRequest, response: Response): Response {
    if (!this.#middleware.includes(HandleCors)) return response
    try {
      return addCorsHeaders(request, response)
    } catch {
      return response
    }
  }

  /** `cache.headers` promised to leave alone a response that sets a cookie: take back what it wrote when one was added later. */
  #dropCacheHeadersForCookies(request: IncomingRequest, response: Response): Response {
    const record = request[CACHE_HEADERS]
    return record !== undefined && response.headers.has('set-cookie') ? withoutCacheHeaders(response, record) : response
  }

  #sendThroughGlobal(state: RequestState): Promise<Response> {
    const { scope, request } = state
    const pipes = this.#middleware.map((cls) => {
      const instance = scope.make(cls)
      state.middleware.push(instance)
      return (passable: HttpRequest, next: (passable: HttpRequest) => Promise<unknown>) =>
        this.#guard(scope, passable, () => instance.handle(passable, next as (r: HttpRequest) => Promise<Response>))
    })
    return scope
      .make(PipelineFactory)
      .make<HttpRequest>()
      .send(request)
      .through(pipes)
      .then((passable) => this.#guard(scope, passable, () => this.#dispatch(scope, passable)))
  }

  #dispatch(scope: Container, request: HttpRequest): Promise<Response> {
    return scope.make(Router).dispatch(request)
  }

  /** Converts a Responsable result, and renders a thrown error at this stage (Laravel's Routing\Pipeline). */
  async #guard(scope: Container, request: HttpRequest, run: () => Promise<unknown>): Promise<Response> {
    try {
      const result = await run()
      if (result instanceof Response) return result
      const responsable = result as { toResponse?: (request: unknown) => Response | Promise<Response> } | null
      if (typeof responsable?.toResponse === 'function') return await responsable.toResponse(request)
      throw new HttpServerError('Middleware must return a Response.')
    } catch (error) {
      if (!scope.bound(ExceptionHandler)) throw error
      const handler = scope.make(ExceptionHandler)
      await handler.report(error)
      return handler.render(request, error)
    }
  }

  /** Last resort: the handler failed or isn't bound. Never throws. */
  async #renderLast(scope: Container, request: HttpRequest, error: unknown): Promise<Response> {
    if (scope.bound(ExceptionHandler)) {
      try {
        const handler = scope.make(ExceptionHandler)
        await handler.report(error)
        return await handler.render(request, error)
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
