import {
  HttpRequest,
  Redirector,
  ResponseFactory,
  UrlGenerator,
  type BodyInit,
  type HeadersInit,
  type HttpResponse,
  type RedirectResponse,
  type RouteArguments,
  type RouteName,
} from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { HttpException, HttpResponseException } from './errors'
import type { IncomingRequest } from './IncomingRequest'

/**
 * request() → the current request (Laravel's Illuminate\Http\Request: the HttpRequest contract plus its extras, such
 * as string()); request('key', default) → its input.
 */
export function request(): IncomingRequest
export function request<T = unknown>(key: string, defaultValue?: T): T
export function request(key?: string, defaultValue?: unknown): unknown {
  const current = inject(HttpRequest)
  return key === undefined ? current : current.input(key, defaultValue)
}

/** response() → the ResponseFactory; response(content, status, headers) → an HttpResponse. */
export function response(): ResponseFactory
export function response(content: BodyInit | null, status?: number, headers?: HeadersInit): HttpResponse
export function response(content?: BodyInit | null, status?: number, headers?: HeadersInit): ResponseFactory | HttpResponse {
  const factory = inject(ResponseFactory)
  return content === undefined ? factory : factory.make(content, status, headers)
}

/** The Redirector with its route() typed by the generated route names and their parameters. */
export type TypedRedirector = Omit<Redirector, 'route'> & {
  route<N extends RouteName>(name: N, ...args: RouteArguments<N, [status?: number]>): RedirectResponse
}

/** redirect() → the Redirector; redirect('/path', status) → a RedirectResponse. */
export function redirect(): TypedRedirector
export function redirect(to: string, status?: number): RedirectResponse
export function redirect(to?: string, status?: number): TypedRedirector | RedirectResponse {
  const redirector = inject(Redirector)
  return to === undefined ? redirector : redirector.to(to, status)
}

/** Redirect to the previous URL (same argument order as Redirector.back()). */
export function back(fallback?: string, status?: number): RedirectResponse {
  return inject(Redirector).back(fallback, status)
}

/** url() → the UrlGenerator; url('/path', query, absolute) → a URL. */
export function url(): UrlGenerator
export function url(path: string, query?: Record<string, unknown>, absolute?: boolean): string
export function url(path?: string, query?: Record<string, unknown>, absolute?: boolean): UrlGenerator | string {
  const generator = inject(UrlGenerator)
  return path === undefined ? generator : generator.to(path, query, absolute)
}

/**
 * The URL of a named route: route('posts.show', post), route('posts.show', { post, page: 2 }). Once `oriel
 * route:types` has run, the name and the route's parameters are checked.
 */
export function route<N extends RouteName>(name: N, ...args: RouteArguments<N>): string {
  const [parameters, absolute] = args as [parameters?: unknown, absolute?: boolean]
  return inject(UrlGenerator).route(name, parameters, absolute)
}

/** abort(404), abort(403, 'Nope', headers), or abort(response) to send a ready response. */
export function abort(status: number | Response | HttpResponse, message = '', headers: Record<string, string> = {}): never {
  if (typeof status !== 'number') throw new HttpResponseException(status)
  throw new HttpException(status, message, headers)
}

export function abortIf(condition: unknown, status: number | Response | HttpResponse, message = '', headers: Record<string, string> = {}): void {
  if (condition) abort(status, message, headers)
}

export function abortUnless(condition: unknown, status: number | Response | HttpResponse, message = '', headers: Record<string, string> = {}): void {
  if (!condition) abort(status, message, headers)
}
