import {
  ConfigRepository,
  LogManager,
  Redirector,
  UrlGenerator,
  ViewFactory,
  type Application,
  type AuthenticationError,
  type Container,
  type ErrorKind,
  type ExceptionHandler,
  type HttpRequest,
  type OrielError,
  type ValidationError,
} from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { HttpResponse } from '@orieljs/support'
import { debugPage, minimalPage, stackFrames, statusText } from './errorPages'
import { HttpResponseException } from './errors'
import { IncomingRequest } from './IncomingRequest'

export type ReportCallback = (error: unknown) => void | boolean | Promise<void | boolean>
export type RenderCallback = (
  error: unknown,
  request: unknown,
) => Response | HttpResponse | undefined | Promise<Response | HttpResponse | undefined>
export type ErrorClass = abstract new (...args: never[]) => Error
export type JsonWhenCallback = (request: HttpRequest, error: unknown) => boolean

/** Laravel's $internalDontReport: expected errors that are rendered, never logged ('Server' is not here). */
const NOT_REPORTED = new Set<ErrorKind>(['Http', 'ModelNotFound', 'Validation', 'Authentication', 'Authorization', 'TokenMismatch'])
/** Kinds whose message is safe to show to users, at any status (Laravel's HttpException rendering). */
const HTTP_KINDS = new Set<ErrorKind>(['Http', 'ModelNotFound', 'Authorization', 'TokenMismatch'])

const kindOf = (error: unknown): ErrorKind | undefined =>
  typeof error === 'object' && error !== null && typeof (error as OrielError).kind === 'string' ? (error as OrielError).kind : undefined

/** HTTP status for an error. */
export function statusFor(error: unknown): number {
  const status = (error as Partial<OrielError> | null)?.status
  switch (kindOf(error)) {
    case 'Http':
      return status ?? 500
    case 'ModelNotFound':
      return 404
    case 'Authorization':
      return status ?? 403
    case 'TokenMismatch':
      return 419
    case 'Authentication':
      return 401
    case 'Validation':
      return status ?? 422
    case 'Server':
      return status ?? 500
    default:
      return 500
  }
}

/** "The title field is required. (and 2 more errors)" (Laravel's ValidationException::summarize). */
export function summarizeValidation(errors: Record<string, string[]>): string {
  const messages = Object.values(errors).flat()
  if (messages.length === 0) return 'The given data was invalid.'
  const more = messages.length - 1
  return more === 0 ? messages[0]! : `${messages[0]!} (and ${more} more ${more === 1 ? 'error' : 'errors'})`
}

/** An HTTP-like error: its message may be shown and it doesn't get the debug page. */
const isHttpLike = (error: unknown): boolean => {
  const kind = kindOf(error)
  return kind !== undefined && HTTP_KINDS.has(kind)
}

/** The exception handler: report through the LogManager, render by error kind. */
export class ErrorHandler implements ExceptionHandler {
  /** Input keys never flashed back on a validation redirect. */
  protected dontFlash = ['current_password', 'password', 'password_confirmation']
  readonly #reportCallbacks: ReportCallback[] = []
  readonly #renderCallbacks: RenderCallback[] = []
  readonly #dontReport: ErrorClass[] = []
  readonly #reported = new WeakSet<object>()
  #jsonWhen: JsonWhenCallback | undefined

  constructor(protected readonly app: Application) {}

  reportUsing(callback: ReportCallback): void {
    this.#reportCallbacks.push(callback)
  }

  renderUsing(callback: RenderCallback): void {
    this.#renderCallbacks.push(callback)
  }

  ignore(...classes: ErrorClass[]): void {
    this.#dontReport.push(...classes)
  }

  /** Laravel's shouldRenderJsonWhen(): the callback decides JSON or HTML instead of the Accept header. */
  shouldRenderJsonWhen(callback: JsonWhenCallback): void {
    this.#jsonWhen = callback
  }

  /** Laravel's shouldReturnJson(): the shouldRenderJsonWhen() callback when set, else request.expectsJson(). */
  protected shouldReturnJson(request: HttpRequest, error: unknown): boolean {
    return this.#jsonWhen !== undefined ? this.#jsonWhen(request, error) : request.expectsJson()
  }

  shouldReport(error: unknown): boolean {
    const kind = kindOf(error)
    if (kind !== undefined && NOT_REPORTED.has(kind)) return false
    return !this.#dontReport.some((cls) => error instanceof cls)
  }

  /** Report callbacks first (returning false stops the default log), then LogManager.error(), else console.error. Once per error. */
  async report(error: unknown): Promise<void> {
    if (!this.shouldReport(error)) return
    if (typeof error === 'object' && error !== null) {
      if (this.#reported.has(error)) return
      this.#reported.add(error)
    }
    try {
      for (const callback of this.#reportCallbacks) if ((await callback(error)) === false) return
      const container = this.#container()
      if (container.bound(LogManager)) {
        const message = error instanceof Error ? error.message : String(error)
        container.make(LogManager).error(message, { exception: error })
      } else {
        console.error(error)
      }
    } catch (reportError) {
      console.error(reportError)
    }
  }

  async render(request: unknown, error: unknown): Promise<HttpResponse> {
    for (const callback of this.#renderCallbacks) {
      const response = await callback(error, request)
      if (HttpResponse.isResponse(response)) return HttpResponse.from(response)
    }
    if (error instanceof HttpResponseException) return HttpResponse.from(error.response)
    const custom = await this.#renderCustom(request, error)
    if (custom !== undefined) return custom

    const http = this.#httpRequest(request)
    const kind = kindOf(error)
    let response: HttpResponse
    if (kind === 'Validation') response = await this.#renderValidation(http, error as ValidationError)
    else if (kind === 'Authentication') response = await this.#renderAuthentication(http, error as AuthenticationError)
    else if (this.shouldReturnJson(http, error)) response = this.#renderJson(error)
    else response = await this.#renderHtml(http, error)

    const headers = (error as Partial<OrielError> | null)?.headers
    return headers === undefined ? response : withHeaders(response, headers)
  }

  /** An error with its own render(request) or toResponse(request) (Laravel's renderable exceptions / Responsable). */
  async #renderCustom(request: unknown, error: unknown): Promise<HttpResponse | undefined> {
    if (typeof error !== 'object' || error === null) return undefined
    const candidate = error as { render?: (request: unknown) => unknown; toResponse?: (request: unknown) => unknown }
    for (const method of [candidate.render, candidate.toResponse]) {
      if (typeof method !== 'function') continue
      const response = await method.call(error, request)
      if (HttpResponse.isResponse(response)) return HttpResponse.from(response)
    }
    return undefined
  }

  async #renderValidation(request: HttpRequest, error: ValidationError): Promise<HttpResponse> {
    if (this.shouldReturnJson(request, error)) {
      return this.#json({ message: summarizeValidation(error.errors), errors: error.errors }, statusFor(error))
    }
    const input = { ...request.input<Record<string, unknown>>() }
    for (const key of this.dontFlash) delete input[key]
    const container = this.#container()
    if (!container.bound(Redirector)) {
      return this.#redirect(error.redirectTo ?? request.header('referer') ?? '/')
    }
    const redirector = container.make(Redirector)
    const redirect = error.redirectTo !== undefined ? redirector.to(error.redirectTo) : redirector.back()
    // An app's own Redirector may still give a Promise or a web Response, as the contract once allowed.
    return HttpResponse.from(await redirect.withInput(input).withErrors(error.errors, error.errorBag).toResponse(request))
  }

  async #renderAuthentication(request: HttpRequest, error: AuthenticationError): Promise<HttpResponse> {
    if (this.shouldReturnJson(request, error)) return this.#json({ message: error.message || 'Unauthenticated.' }, 401)
    const target = error.redirectTo ?? this.#guestRedirect(request)
    const container = this.#container()
    if (!container.bound(Redirector)) return this.#redirect(target)
    const redirector = container.make(Redirector) as Redirector & { guest?: (path: string) => { toResponse(r: unknown): unknown } }
    const redirect = typeof redirector.guest === 'function' ? redirector.guest(target) : redirector.to(target)
    // An app's own Redirector may still give a Promise or a web Response, as the contract once allowed.
    return HttpResponse.from((await redirect.toResponse(request)) as Response | HttpResponse)
  }

  /** config('http.redirect_guests_to'), then route('login'), then '/login'. */
  #guestRedirect(request: HttpRequest): string {
    const configured = this.#config<unknown>('http.redirect_guests_to', undefined)
    if (typeof configured === 'function') return String((configured as (request: HttpRequest) => string)(request))
    if (typeof configured === 'string' && configured !== '') return configured
    const container = this.#container()
    if (container.bound(UrlGenerator)) {
      const url = container.make(UrlGenerator)
      if (url.hasRoute('login')) return url.route('login')
    }
    return '/login'
  }

  #renderJson(error: unknown): HttpResponse {
    const status = statusFor(error)
    if (isHttpLike(error)) {
      const message = error instanceof Error && error.message !== '' ? error.message : statusText(status)
      return this.#json({ message }, status)
    }
    if (!this.#debug()) return this.#json({ message: 'Server Error' }, status)
    const err = error instanceof Error ? error : new Error(String(error))
    const [frame] = stackFrames(err)
    return this.#json(
      {
        message: err.message,
        exception: err.name,
        file: frame?.file,
        line: frame?.line,
        trace: stackFrames(err).map((entry) => entry.text),
      },
      status,
    )
  }

  async #renderHtml(request: HttpRequest, error: unknown): Promise<HttpResponse> {
    const status = statusFor(error)
    if (!isHttpLike(error) && this.#debug()) {
      return this.#html(await debugPage(error, request.method(), request.fullUrl()), status)
    }
    const message = status === 403 && error instanceof Error && error.message !== '' ? error.message : statusText(status)
    const view = await this.#errorView(status, error, message)
    return this.#html(view ?? minimalPage(status, message), status)
  }

  /** resources/views/errors/{status}.tsx, then errors/4xx or errors/5xx, through the ViewFactory. */
  async #errorView(status: number, error: unknown, message: string): Promise<string | undefined> {
    const container = this.#container()
    if (!container.bound(ViewFactory)) return undefined
    const views = container.make(ViewFactory)
    for (const name of [`errors.${status}`, `errors.${Math.floor(status / 100)}xx`]) {
      if (!views.exists(name)) continue
      try {
        return await views.make(name, { exception: error, status, message }).render()
      } catch (viewError) {
        await this.report(viewError)
        return undefined
      }
    }
    return undefined
  }

  #httpRequest(request: unknown): HttpRequest {
    if (typeof request === 'object' && request !== null && typeof (request as HttpRequest).expectsJson === 'function') {
      return request as HttpRequest
    }
    return new IncomingRequest(request instanceof Request ? request : new Request('http://localhost/'))
  }

  #json(body: unknown, status: number): HttpResponse {
    return new HttpResponse(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  }

  #html(body: string, status: number): HttpResponse {
    return new HttpResponse(body, { status, headers: { 'content-type': 'text/html; charset=utf-8' } })
  }

  #redirect(location: string): HttpResponse {
    return new HttpResponse(null, { status: 302, headers: { Location: location } })
  }

  #debug(): boolean {
    return this.#config<unknown>('app.debug', false) === true
  }

  #config<T>(key: string, fallback: T): T {
    return this.app.bound(ConfigRepository) ? this.app.make(ConfigRepository).get<T>(key, fallback) : fallback
  }

  /** The request scope while handling a request (so scoped services resolve), else the application. */
  #container(): Container {
    return currentContainer() ?? this.app
  }
}

/** `response` with the headers added (an HttpResponse's headers can always be set). */
function withHeaders(response: HttpResponse, extra: Record<string, string>): HttpResponse {
  for (const [name, value] of Object.entries(extra)) response.headers.set(name, value)
  return response
}
