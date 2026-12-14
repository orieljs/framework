import { token, type Class } from './Container'
import type { Responsable } from './Support'
import type { HttpRequest, HttpResponse, Middleware, MiddlewareClass } from './Http'
import type { MessageBag } from './Validation'

/** Public method names of a controller (excludes non-function members). */
export type ActionMethods<C> = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [K in keyof C]: C[K] extends (...args: any[]) => unknown ? K : never
}[keyof C] &
  string

export type ControllerAction<C> = readonly [Class<C>, ActionMethods<C>]
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type RouteClosure = (...args: any[]) => unknown
/** A class with __invoke(): Route.get('/counter', Counter) (single-action controllers, full-page Live components). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type InvokableClass = Class<{ __invoke(...args: any[]): unknown }>
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type RouteAction = RouteClosure | ControllerAction<any> | InvokableClass
export type MiddlewareReference = string | MiddlewareClass

export interface Route {
  readonly methods: readonly string[]
  readonly uri: string
  getName(): string | undefined
  name(name: string): this
  middleware(...middleware: Array<MiddlewareReference | readonly MiddlewareReference[]>): this
  withoutMiddleware(...middleware: MiddlewareReference[]): this
  where(parameter: string, pattern: string): this
  where(patterns: Record<string, string>): this
}

export interface RouteRegistrar {
  prefix(prefix: string): RouteRegistrar
  name(prefix: string): RouteRegistrar
  middleware(...middleware: Array<MiddlewareReference | readonly MiddlewareReference[]>): RouteRegistrar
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
  get<C>(uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): Route
  post<C>(uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): Route
  put<C>(uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): Route
  patch<C>(uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): Route
  delete<C>(uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): Route
  options<C>(uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): Route
  any<C>(uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): Route
  match<C>(methods: string[], uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): Route
  redirect(from: string, to: string, status?: number): Route
  view(uri: string, view: string, data?: Record<string, unknown>): Route
  /** Route.inertia('/about', 'About', props): a GET route that renders an Inertia page (Laravel's Route::inertia). */
  inertia(uri: string, component: string, props?: Record<string, unknown>): Route
  resource(name: string, controller: Class<unknown>, options?: ResourceOptions): void
  apiResource(name: string, controller: Class<unknown>, options?: ResourceOptions): void
  fallback(action: RouteAction): Route
  prefix(prefix: string): RouteRegistrar
  name(prefix: string): RouteRegistrar
  middleware(...middleware: Array<MiddlewareReference | readonly MiddlewareReference[]>): RouteRegistrar
  controller(controller: Class<unknown>): RouteRegistrar
  /** Explicit model binding: Route.model('author', User). */
  model(parameter: string, model: Class<unknown>): void
  /** Custom binding resolver. */
  bind(parameter: string, resolver: (value: string) => unknown | Promise<unknown>): void
  pattern(parameter: string, pattern: string): void
  /** Name a middleware class, e.g. aliasMiddleware('auth', Authenticate). */
  aliasMiddleware(name: string, middleware: MiddlewareClass): this
  /** Define (or replace) a middleware group such as 'web' or 'api'. */
  middlewareGroup(name: string, middleware: MiddlewareReference[]): this
  /** Append to a group unless it is already present. */
  pushMiddlewareToGroup(group: string, middleware: MiddlewareReference): this
  getMiddlewareGroups(): Record<string, MiddlewareReference[]>
  getRoutes(): readonly Route[]
  current(): Route | undefined
  /** Match the request, bind parameters, run the route middleware and the action. Called by the Http kernel. */
  dispatch(request: HttpRequest): Promise<HttpResponse>
}

/** The route matched for the current request (scope-local; set by the router before route middleware runs). */
export interface CurrentRoute {
  readonly route: Route
  /** Route parameters after model binding, in URI order. */
  readonly parameters: Record<string, unknown>
  /** Resolved route middleware instances, for HttpKernel.terminate(). */
  readonly middleware: Middleware[]
}
export const CurrentRoute = token<CurrentRoute>('Routing.CurrentRoute')
export const Router = token<Router>('Routing.Router')

/**
 * Resolves implicit route-model bindings by naming convention ({post} → Post).
 * Bound by Database so that Routing never imports Database.
 * Returns undefined when no model matches the parameter name. Throws ModelNotFound when the model exists but the row doesn't.
 */
export interface RouteModelResolver {
  resolve(parameter: string, value: string, field?: string): Promise<unknown | undefined>
  resolveExplicit(model: Class<unknown>, value: string, field?: string): Promise<unknown>
}
export const RouteModelResolver = token<RouteModelResolver>('Routing.ModelResolver')

/**
 * Route name → parameters, for the typed route() and redirect().route() helpers. Empty until `oriel route:types`
 * augments it (types/routes.d.ts); while it is empty any string is accepted. The contracts themselves keep taking
 * strings: the framework builds route names at run time.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface RouteList {}

/** A route name: the generated ones, or any string before `oriel route:types` has run. */
export type RouteName = [keyof RouteList] extends [never] ? string : Extract<keyof RouteList, string>

/** A route parameter's value: a scalar, or a model (its route key, or the `{post:slug}` column, goes in the URL). */
export type RouteParameter = string | number | bigint | boolean | { getRouteKey(): unknown }

type GeneratedParameters<N extends keyof RouteList> = { [K in keyof RouteList[N]]: RouteParameter }
type RequiredParameters<P> = { [K in keyof P]-?: Record<never, never> extends Pick<P, K> ? never : K }[keyof P]

/**
 * A named route's parameters: named (`{ post }`, extra keys become the query string), one value (it fills the first
 * parameter), or values in URI order (`[post, comment]`).
 */
export type RouteParameters<N extends string> = N extends keyof RouteList
  ? (GeneratedParameters<N> & Record<string, unknown>) | RouteParameter | readonly RouteParameter[]
  : unknown

/**
 * The arguments after a route name in route() and redirect().route(): the parameters, required when the route has a
 * required one, then `Rest` (route()'s `absolute`, redirect().route()'s `status`). Before `oriel route:types` has
 * named the route, anything is accepted.
 */
export type RouteArguments<N extends string, Rest extends unknown[] = [absolute?: boolean]> = N extends keyof RouteList
  ? [RequiredParameters<RouteList[N]>] extends [never]
    ? [parameters?: RouteParameters<N>, ...rest: Rest]
    : [parameters: RouteParameters<N>, ...rest: Rest]
  : [parameters?: unknown, ...rest: Rest]

export interface UrlGenerator {
  to(path: string, query?: Record<string, unknown>, absolute?: boolean): string
  route(name: string, parameters?: unknown, absolute?: boolean): string
  asset(path: string): string
  current(): string
  previous(fallback?: string): string
  hasRoute(name: string): boolean
  /** A URL to a named route with a `signature` query (HMAC-SHA256 keyed by APP_KEY); `expiration` adds `expires`. */
  signedRoute(name: string, parameters?: unknown, expiration?: Date | number, absolute?: boolean): string
  /** signedRoute() that expires: a Date, or seconds from now. */
  temporarySignedRoute(name: string, expiration: Date | number, parameters?: unknown, absolute?: boolean): string
  /** Whether the request URL carries a valid, unexpired signature (`absolute: false` signs the path only). */
  hasValidSignature(request: HttpRequest, absolute?: boolean): boolean
}
export const UrlGenerator = token<UrlGenerator>('Routing.UrlGenerator')

export interface RedirectResponse extends Responsable {
  readonly targetUrl: string
  with(key: string | Record<string, unknown>, value?: unknown): this
  /** Flashes the errors (a record, or a validator's `errors()`) into the bag, `default` unless named. */
  withErrors(errors: Record<string, string | string[]> | MessageBag, bag?: string): this
  withInput(input?: Record<string, unknown>): this
  withCookie(name: string, value: string, minutes?: number): this
  header(name: string, value: string): this
  /** For a middleware, which returns a response: `return redirect('/home').toResponse()`. */
  toResponse(request?: unknown): HttpResponse
}

export interface Redirector {
  to(path: string, status?: number): RedirectResponse
  route(name: string, parameters?: unknown, status?: number): RedirectResponse
  back(fallback?: string, status?: number): RedirectResponse
  intended(fallback?: string, status?: number): RedirectResponse
  away(url: string, status?: number): RedirectResponse
  /** Remembers the URL a guest was going to (for intended()), then redirects to `path`. */
  guest(path: string, status?: number): RedirectResponse
  /** Redirects to the current URL. */
  refresh(status?: number): RedirectResponse
  setIntendedUrl(url: string): void
}
export const Redirector = token<Redirector>('Routing.Redirector')
