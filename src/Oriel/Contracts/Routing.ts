import { token, type Class } from './Container'
import type { Responsable } from './Support'
import type { MiddlewareClass } from './Http'

/** Public method names of a controller (excludes non-function members). */
export type ActionMethods<C> = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [K in keyof C]: C[K] extends (...args: any[]) => unknown ? K : never
}[keyof C] &
  string

export type ControllerAction<C> = readonly [Class<C>, ActionMethods<C>]
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type RouteClosure = (...args: any[]) => unknown
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type RouteAction = RouteClosure | ControllerAction<any>
export type MiddlewareReference = string | MiddlewareClass

export interface Route {
  readonly methods: readonly string[]
  readonly uri: string
  getName(): string | undefined
  name(name: string): this
  middleware(...middleware: MiddlewareReference[]): this
  withoutMiddleware(...middleware: MiddlewareReference[]): this
  where(parameter: string, pattern: string): this
  where(patterns: Record<string, string>): this
}

export interface RouteRegistrar {
  prefix(prefix: string): RouteRegistrar
  name(prefix: string): RouteRegistrar
  middleware(...middleware: MiddlewareReference[]): RouteRegistrar
  controller(controller: Class<unknown>): RouteRegistrar
  group(routes: () => void | Promise<void>): Promise<void>
}

export interface ResourceOptions {
  only?: string[]
  except?: string[]
  parameters?: Record<string, string>
  names?: Record<string, string>
}

export interface Router {
  get<C>(uri: string, action: ControllerAction<C> | RouteClosure): Route
  post<C>(uri: string, action: ControllerAction<C> | RouteClosure): Route
  put<C>(uri: string, action: ControllerAction<C> | RouteClosure): Route
  patch<C>(uri: string, action: ControllerAction<C> | RouteClosure): Route
  delete<C>(uri: string, action: ControllerAction<C> | RouteClosure): Route
  options<C>(uri: string, action: ControllerAction<C> | RouteClosure): Route
  any<C>(uri: string, action: ControllerAction<C> | RouteClosure): Route
  match<C>(methods: string[], uri: string, action: ControllerAction<C> | RouteClosure): Route
  redirect(from: string, to: string, status?: number): Route
  view(uri: string, view: string, data?: Record<string, unknown>): Route
  resource(name: string, controller: Class<unknown>, options?: ResourceOptions): void
  apiResource(name: string, controller: Class<unknown>, options?: ResourceOptions): void
  fallback(action: RouteAction): Route
  prefix(prefix: string): RouteRegistrar
  name(prefix: string): RouteRegistrar
  middleware(...middleware: MiddlewareReference[]): RouteRegistrar
  controller(controller: Class<unknown>): RouteRegistrar
  /** Explicit model binding: Route.model('author', User). */
  model(parameter: string, model: Class<unknown>): void
  /** Custom binding resolver. */
  bind(parameter: string, resolver: (value: string) => unknown | Promise<unknown>): void
  pattern(parameter: string, pattern: string): void
  getRoutes(): readonly Route[]
  current(): Route | undefined
}
export const Router = token<Router>('Routing.Router')

/**
 * Resolves implicit route-model bindings by naming convention ({post} → Post).
 * Bound by Database (Wave 1) so that Routing never imports Database.
 * Returns undefined when no model matches the parameter name. Throws ModelNotFound when the model exists but the row doesn't.
 */
export interface RouteModelResolver {
  resolve(parameter: string, value: string, field?: string): Promise<unknown | undefined>
  resolveExplicit(model: Class<unknown>, value: string, field?: string): Promise<unknown>
}
export const RouteModelResolver = token<RouteModelResolver>('Routing.ModelResolver')

export interface UrlGenerator {
  to(path: string, query?: Record<string, unknown>, absolute?: boolean): string
  route(name: string, parameters?: unknown, absolute?: boolean): string
  asset(path: string): string
  current(): string
  previous(fallback?: string): string
  hasRoute(name: string): boolean
}
export const UrlGenerator = token<UrlGenerator>('Routing.UrlGenerator')

export interface RedirectResponse extends Responsable {
  readonly targetUrl: string
  with(key: string | Record<string, unknown>, value?: unknown): this
  withErrors(errors: Record<string, string | string[]>, bag?: string): this
  withInput(input?: Record<string, unknown>): this
  withCookie(name: string, value: string, minutes?: number): this
}

export interface Redirector {
  to(path: string, status?: number): RedirectResponse
  route(name: string, parameters?: unknown, status?: number): RedirectResponse
  back(fallback?: string, status?: number): RedirectResponse
  intended(fallback?: string): RedirectResponse
  away(url: string, status?: number): RedirectResponse
}
export const Redirector = token<Redirector>('Routing.Redirector')
