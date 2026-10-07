import type { Class, ControllerAction, InvokableClass, MiddlewareReference, ResourceOptions, RouteClosure, RouteRegistrar } from '@orieljs/contracts'
import type { RouteDefinition, RouteHandler } from './RouteDefinition'

/** Attributes shared by the routes of a group (Laravel's group attribute array). */
export interface GroupAttributes {
  prefix?: string
  /** Name prefix ('admin.'). */
  as?: string
  middleware?: MiddlewareReference[]
  controller?: Class<unknown>
}

/** What a GroupRegistrar needs from the router. */
export interface GroupHost {
  group(attributes: GroupAttributes, routes: () => void | Promise<void>): Promise<void>
  addRoute(methods: readonly string[], uri: string, action: RouteHandler): RouteDefinition
  resource(name: string, controller: Class<unknown>, options?: ResourceOptions): void
  apiResource(name: string, controller: Class<unknown>, options?: ResourceOptions): void
}

/** Every HTTP verb a route can respond to. BaseRouter reuses this instead of redeclaring it. */
export const ALL_VERBS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']

/** Merges a nested group's attributes into its parent's, like Laravel's RouteGroup::merge. */
export function mergeGroup(parent: GroupAttributes, child: GroupAttributes): GroupAttributes {
  const prefix = [parent.prefix, child.prefix]
    .map((part) => (part ?? '').replace(/^\/+|\/+$/g, ''))
    .filter((part) => part !== '')
    .join('/')
  const merged: GroupAttributes = {
    middleware: [...(parent.middleware ?? []), ...(child.middleware ?? [])],
  }
  if (prefix !== '') merged.prefix = prefix
  const as = (parent.as ?? '') + (child.as ?? '')
  if (as !== '') merged.as = as
  const controller = child.controller ?? parent.controller
  if (controller !== undefined) merged.controller = controller
  return merged
}

/**
 * Route.prefix('admin').name('admin.').middleware('auth').group(() => …), and the one-route form
 * Route.middleware('auth').get('/x', action) (Laravel's RouteRegistrar).
 */
export class GroupRegistrar implements RouteRegistrar {
  readonly #attributes: GroupAttributes = {}

  constructor(private readonly router: GroupHost) {}

  prefix(prefix: string): this {
    this.#attributes.prefix = prefix
    return this
  }

  name(prefix: string): this {
    this.#attributes.as = prefix
    return this
  }

  middleware(...middleware: Array<MiddlewareReference | readonly MiddlewareReference[]>): this {
    this.#attributes.middleware = [...(this.#attributes.middleware ?? []), ...middleware.flat()]
    return this
  }

  controller(controller: Class<unknown>): this {
    this.#attributes.controller = controller
    return this
  }

  group(routes: () => void | Promise<void>): Promise<void> {
    return this.router.group({ ...this.#attributes }, routes)
  }

  get<C>(uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): RouteDefinition {
    return this.#one(['GET', 'HEAD'], uri, action)
  }

  post<C>(uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): RouteDefinition {
    return this.#one(['POST'], uri, action)
  }

  put<C>(uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): RouteDefinition {
    return this.#one(['PUT'], uri, action)
  }

  patch<C>(uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): RouteDefinition {
    return this.#one(['PATCH'], uri, action)
  }

  delete<C>(uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): RouteDefinition {
    return this.#one(['DELETE'], uri, action)
  }

  options<C>(uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): RouteDefinition {
    return this.#one(['OPTIONS'], uri, action)
  }

  any<C>(uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): RouteDefinition {
    return this.#one(ALL_VERBS, uri, action)
  }

  match<C>(methods: string[], uri: string, action: ControllerAction<C> | RouteClosure | InvokableClass | string): RouteDefinition {
    return this.#one(methods, uri, action)
  }

  resource(name: string, controller: Class<unknown>, options?: ResourceOptions): void {
    void this.router.group({ ...this.#attributes }, () => this.router.resource(name, controller, options))
  }

  apiResource(name: string, controller: Class<unknown>, options?: ResourceOptions): void {
    void this.router.group({ ...this.#attributes }, () => this.router.apiResource(name, controller, options))
  }

  #one(methods: readonly string[], uri: string, action: RouteHandler): RouteDefinition {
    let route: RouteDefinition | undefined
    void this.router.group({ ...this.#attributes }, () => {
      route = this.router.addRoute(methods, uri, action)
    })
    return route!
  }
}
