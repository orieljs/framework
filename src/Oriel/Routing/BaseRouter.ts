import {
  CurrentRoute,
  InertiaFactory,
  UrlGenerator,
  ViewFactory,
  type Class,
  type Container,
  type ControllerAction,
  type HttpRequest,
  type InvokableClass,
  type MiddlewareClass,
  type MiddlewareReference,
  type ResourceOptions,
  type RouteAction,
  type RouteClosure,
  type Router,
} from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { HttpResponse } from '@orieljs/support'
import { substituteBindings } from './bindings'
import { dispatchRoute } from './dispatch'
import { RoutingError } from './errors'
import { ALL_VERBS, GroupRegistrar, mergeGroup, type GroupAttributes } from './GroupRegistrar'
import { resourceRoutes } from './resource'
import { compareRoutes, RouteDefinition, type RouteHandler } from './RouteDefinition'

export type RouteBinder = (value: string) => unknown | Promise<unknown>

/** Laravel's Illuminate\Routing\Router: registration, groups, patterns, bindings, middleware aliases/groups and dispatch. */
export class BaseRouter implements Router {
  readonly #routes: RouteDefinition[] = []
  #sorted: RouteDefinition[] | undefined
  /** Bumped when an alias or a group changes; routes resolve their middleware again when it has. */
  #middlewareRevision = 0
  readonly #groupStack: GroupAttributes[] = []
  readonly #patterns: Record<string, string> = {}
  #patternVersion = 0
  readonly #aliases: Record<string, MiddlewareClass> = {}
  readonly #groups: Record<string, MiddlewareReference[]> = { web: [], api: [] }
  readonly #binders = new Map<string, RouteBinder>()
  readonly #models = new Map<string, Class<unknown>>()

  /** `container` is the application; request-time lookups use the current (request) container first. */
  constructor(protected readonly container?: Container) {}

  get<C>(uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): RouteDefinition {
    return this.addRoute(['GET', 'HEAD'], uri, action)
  }

  post<C>(uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): RouteDefinition {
    return this.addRoute(['POST'], uri, action)
  }

  put<C>(uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): RouteDefinition {
    return this.addRoute(['PUT'], uri, action)
  }

  patch<C>(uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): RouteDefinition {
    return this.addRoute(['PATCH'], uri, action)
  }

  delete<C>(uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): RouteDefinition {
    return this.addRoute(['DELETE'], uri, action)
  }

  options<C>(uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): RouteDefinition {
    return this.addRoute(['OPTIONS'], uri, action)
  }

  any<C>(uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): RouteDefinition {
    return this.addRoute(ALL_VERBS, uri, action)
  }

  match<C>(methods: string[], uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): RouteDefinition {
    return this.addRoute(methods, uri, action)
  }

  /** Registers a route with the current group's prefix, name prefix, middleware and controller. GET implies HEAD. */
  addRoute(methods: readonly string[], uri: string, action: RouteHandler, options: { fallback?: boolean } = {}): RouteDefinition {
    const group = this.#groupStack.at(-1) ?? {}
    const verbs = methods.map((method) => method.toUpperCase())
    if (verbs.includes('GET') && !verbs.includes('HEAD')) verbs.push('HEAD')
    if (typeof action === 'string' && group.controller === undefined) {
      throw new RoutingError(
        `Route action [${action}] needs a controller. Use Route.controller(X).group(...) or pass [Controller, '${action}'].`,
      )
    }
    const prefix = (group.prefix ?? '').replace(/^\/+|\/+$/g, '')
    const path = uri.replace(/^\/+|\/+$/g, '')
    const route = new RouteDefinition(verbs, [prefix, path].filter((part) => part !== '').join('/'), action, {
      ...(group.as !== undefined && { namePrefix: group.as }),
      ...(group.middleware !== undefined && { middleware: group.middleware }),
      ...(group.controller !== undefined && { controller: group.controller }),
      ...(options.fallback === true && { fallback: true }),
    })
    this.#routes.push(route)
    this.#sorted = undefined
    return route
  }

  /** Route.redirect('/here', '/there'): any verb, 302 by default; '{param}' in the target is filled from the URI. */
  redirect(from: string, to: string, status = 302): RouteDefinition {
    const holder: { route?: RouteDefinition } = {}
    const action = (...values: unknown[]) => {
      const parameters = new Map(holder.route!.parameters.map((parameter, index) => [parameter.name, values[index]]))
      const target = to.replace(/\{(\w+)\??\}/g, (_match, name: string) => {
        const value = parameters.get(name)
        return value === undefined || value === null ? '' : encodeURIComponent(String(value))
      })
      const container = currentContainer() ?? this.container
      const location = container?.bound(UrlGenerator) ? container.make(UrlGenerator).to(target) : target
      return new HttpResponse(null, { status, headers: { Location: location } })
    }
    holder.route = this.any(from, action)
    return holder.route
  }

  permanentRedirect(from: string, to: string): RouteDefinition {
    return this.redirect(from, to, 301)
  }

  /** Route.view('/about', 'pages.about', data): GET/HEAD; route parameters are merged into the view data. */
  view(uri: string, view: string, data: Record<string, unknown> = {}): RouteDefinition {
    const holder: { route?: RouteDefinition } = {}
    const action = (...values: unknown[]) => {
      const parameters = Object.fromEntries(holder.route!.parameters.map((parameter, index) => [parameter.name, values[index]]))
      const container = currentContainer() ?? this.container
      if (container === undefined) throw new RoutingError(`Cannot render view [${view}]: no container is available.`)
      return container.make(ViewFactory).make(view, { ...data, ...parameters })
    }
    holder.route = this.addRoute(['GET', 'HEAD'], uri, action)
    return holder.route
  }

  /**
   * Route.inertia('/about', 'About', props): GET/HEAD; renders the page through the InertiaFactory (resolved when
   * the route runs, so Routing needs no Inertia import). Route parameters are merged into the props.
   */
  inertia(uri: string, component: string, props: Record<string, unknown> = {}): RouteDefinition {
    const holder: { route?: RouteDefinition } = {}
    const action = (...values: unknown[]) => {
      const parameters = Object.fromEntries(holder.route!.parameters.map((parameter, index) => [parameter.name, values[index]]))
      const container = currentContainer() ?? this.container
      if (container === undefined || !container.bound(InertiaFactory)) {
        throw new RoutingError(`Cannot render Inertia page [${component}]: no InertiaFactory is bound.`)
      }
      return container.make(InertiaFactory).render(component, { ...props, ...parameters })
    }
    holder.route = this.addRoute(['GET', 'HEAD'], uri, action)
    return holder.route
  }

  resource(name: string, controller: Class<unknown>, options: ResourceOptions = {}): void {
    this.#registerResource(name, controller, options, false)
  }

  apiResource(name: string, controller: Class<unknown>, options: ResourceOptions = {}): void {
    this.#registerResource(name, controller, options, true)
  }

  /** Matches any GET path no other route matches. Always tried last. */
  fallback(action: RouteAction): RouteDefinition {
    return this.addRoute(['GET', 'HEAD'], '{fallbackPlaceholder}', action, { fallback: true })
  }

  prefix(prefix: string): GroupRegistrar {
    return new GroupRegistrar(this).prefix(prefix)
  }

  name(prefix: string): GroupRegistrar {
    return new GroupRegistrar(this).name(prefix)
  }

  middleware(...middleware: Array<MiddlewareReference | readonly MiddlewareReference[]>): GroupRegistrar {
    return new GroupRegistrar(this).middleware(...middleware)
  }

  controller(controller: Class<unknown>): GroupRegistrar {
    return new GroupRegistrar(this).controller(controller)
  }

  /**
   * Laravel's Route::group(attributes, callback). A synchronous callback's attributes are popped before this
   * returns, so an unawaited group never leaks into later routes; an async callback keeps them until it settles.
   */
  group(attributes: GroupAttributes, routes: () => void | Promise<void>): Promise<void> {
    const entry = mergeGroup(this.#groupStack.at(-1) ?? {}, attributes)
    this.#groupStack.push(entry)
    const pop = () => {
      const index = this.#groupStack.lastIndexOf(entry)
      if (index !== -1) this.#groupStack.splice(index, 1)
    }
    let result: void | Promise<void>
    try {
      result = routes()
    } catch (error) {
      pop()
      throw error
    }
    if (result instanceof Promise) return result.finally(pop)
    pop()
    return Promise.resolve()
  }

  model(parameter: string, model: Class<unknown>): void {
    this.#models.set(parameter, model)
  }

  bind(parameter: string, resolver: RouteBinder): void {
    this.#binders.set(parameter, resolver)
  }

  pattern(parameter: string, pattern: string): void {
    this.#patterns[parameter] = pattern
    this.#patternVersion++
  }

  patterns(patterns: Record<string, string>): void {
    for (const [parameter, pattern] of Object.entries(patterns)) this.pattern(parameter, pattern)
  }

  getPatterns(): Readonly<Record<string, string>> {
    return { ...this.#patterns }
  }

  /** Bumped by pattern(); routes recompile their matcher when it changes. */
  getPatternVersion(): number {
    return this.#patternVersion
  }

  getBinder(parameter: string): RouteBinder | undefined {
    return this.#binders.get(parameter)
  }

  getModel(parameter: string): Class<unknown> | undefined {
    return this.#models.get(parameter)
  }

  /**
   * Binds a matched route's raw parameter values as a request to it would: Route.bind() callbacks, Route.model(),
   * then implicit binding through the RouteModelResolver of `container`. A missing model throws
   * RouteModelNotFoundError (404). Live uses it to check a page route's `can:` middleware again on each update.
   */
  substituteBindings(route: RouteDefinition, values: Readonly<Record<string, string | undefined>>, container: Container): Promise<Record<string, unknown>> {
    return substituteBindings(this, route, values, container)
  }

  aliasMiddleware(name: string, middleware: MiddlewareClass): this {
    this.#aliases[name] = middleware
    this.#middlewareRevision++
    return this
  }

  /** The middleware aliases (Laravel's Router::getMiddleware()). */
  getMiddleware(): Record<string, MiddlewareClass> {
    return { ...this.#aliases }
  }

  middlewareGroup(name: string, middleware: MiddlewareReference[]): this {
    this.#groups[name] = [...middleware]
    this.#middlewareRevision++
    return this
  }

  pushMiddlewareToGroup(group: string, middleware: MiddlewareReference): this {
    const list = (this.#groups[group] ??= [])
    if (!list.includes(middleware)) list.push(middleware)
    this.#middlewareRevision++
    return this
  }

  prependMiddlewareToGroup(group: string, middleware: MiddlewareReference): this {
    const list = (this.#groups[group] ??= [])
    if (!list.includes(middleware)) list.unshift(middleware)
    this.#middlewareRevision++
    return this
  }

  /** Changes whenever an alias or a group does. */
  getMiddlewareRevision(): number {
    return this.#middlewareRevision
  }

  hasMiddlewareGroup(name: string): boolean {
    return Object.hasOwn(this.#groups, name)
  }

  getMiddlewareGroups(): Record<string, MiddlewareReference[]> {
    return Object.fromEntries(Object.entries(this.#groups).map(([name, list]) => [name, [...list]]))
  }

  /** Every route, in registration order. */
  getRoutes(): readonly RouteDefinition[] {
    return [...this.#routes]
  }

  /** Routes in matching order: static segments first, fallbacks last (cached until a route is added). */
  getRoutesByMatchOrder(): readonly RouteDefinition[] {
    return (this.#sorted ??= [...this.#routes].sort(compareRoutes))
  }

  /** The last route registered with this name wins, as in Laravel. */
  getByName(name: string): RouteDefinition | undefined {
    return this.#routes.findLast((route) => route.getName() === name)
  }

  has(...names: string[]): boolean {
    return names.every((name) => this.getByName(name) !== undefined)
  }

  /** The route matched for the current request (read from the request scope). */
  current(): RouteDefinition | undefined {
    const container = currentContainer()
    if (container === undefined || !container.bound(CurrentRoute)) return undefined
    return container.make(CurrentRoute).route as RouteDefinition
  }

  currentRouteName(): string | undefined {
    return this.current()?.getName()
  }

  /** Match, bind and run the route middleware and action (Router.dispatch; called by the Http kernel). */
  dispatch(request: HttpRequest): Promise<HttpResponse> {
    return dispatchRoute(this, request, this.container)
  }

  #registerResource(name: string, controller: Class<unknown>, options: ResourceOptions, api: boolean): void {
    for (const entry of resourceRoutes(name, options, api)) {
      this.addRoute(entry.verbs, entry.uri, [controller, entry.method] as RouteAction).name(entry.name)
    }
  }
}
