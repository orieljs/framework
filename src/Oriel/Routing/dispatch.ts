import { CurrentRoute, type Class, type Container, type HttpRequest, type OrielError } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { HttpResponse } from '@orieljs/support'
import type { BaseRouter } from './BaseRouter'
import { orderForBindings, substituteBindings } from './bindings'
import { MethodNotAllowedHttpError, NotFoundHttpError, RoutingError } from './errors'
import { resolveMiddleware, runMiddleware } from './middleware'
import { normalizePath, type RouteDefinition } from './RouteDefinition'

/** [Controller, 'missing'] (Laravel's BadMethodCallException). */
export class ControllerMethodNotFoundError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'ControllerMethodNotFoundError'
  constructor(controller: string, method: string) {
    super(`Method ${controller}::${method} does not exist.`)
  }
}

// Duplicated in Pipeline's BasePipeline.ts on purpose: Http, Routing and Pipeline may not import each other.
const isClass = (value: unknown): value is Class<object> =>
  typeof value === 'function' && /^class[\s{]/.test(Function.prototype.toString.call(value))

type Match = { route: RouteDefinition; values: Record<string, string | undefined> } | { response: HttpResponse }

function findRoute(router: BaseRouter, request: HttpRequest): Match {
  const method = request.method().toUpperCase()
  // path() is the URL's path without its outer slashes: normalized as the pathname would be, with no web Request made.
  const path = normalizePath(`/${request.path()}`)
  const patterns = router.getPatterns()
  const version = router.getPatternVersion()
  const allowed = new Set<string>()
  for (const route of router.getRoutesByMatchOrder()) {
    const values = route.match(path, patterns, version)
    if (values === undefined) continue
    if (route.methods.includes(method)) return { route, values }
    // A fallback never turns an unknown POST into a 405.
    if (!route.isFallback) for (const verb of route.methods) allowed.add(verb)
  }
  if (allowed.size > 0) {
    // Laravel's automatic OPTIONS response.
    if (method === 'OPTIONS') return { response: new HttpResponse(null, { status: 200, headers: { Allow: [...allowed].join(', ') } }) }
    throw new MethodNotAllowedHttpError(method, request.path(), [...allowed])
  }
  throw new NotFoundHttpError(request.path())
}

/** Calls the route action with the parameters in URI order. Controllers are built by the request scope. */
async function runAction(scope: Container, route: RouteDefinition, parameters: Record<string, unknown>): Promise<unknown> {
  const args = route.parameters.map((parameter) => parameters[parameter.name])
  const action = route.action
  if (typeof action === 'function' && !isClass(action)) return (action as (...values: unknown[]) => unknown)(...args)
  const [cls, method] =
    typeof action === 'string'
      ? [route.controller as Class<object>, action]
      : isClass(action)
        ? [action, '__invoke']
        : [action[0] as Class<object>, String(action[1])]
  const controller = scope.make(cls) as Record<string, unknown>
  const handler = controller[method]
  if (typeof handler !== 'function') throw new ControllerMethodNotFoundError(cls.name, method)
  return (handler as (...values: unknown[]) => unknown).apply(controller, args)
}

/** Each route's middleware, resolved and ordered, until the route's or the router's middleware change. */
const resolved = new WeakMap<RouteDefinition, { router: BaseRouter; routerRevision: number; routeRevision: number; ordered: ReturnType<typeof orderForBindings> }>()

function routeMiddleware(router: BaseRouter, route: RouteDefinition): ReturnType<typeof orderForBindings> {
  const cached = resolved.get(route)
  const routerRevision = router.getMiddlewareRevision()
  const routeRevision = route.middlewareRevision()
  if (cached !== undefined && cached.router === router && cached.routerRevision === routerRevision && cached.routeRevision === routeRevision) {
    return cached.ordered
  }
  const middleware = resolveMiddleware(route.gatherMiddleware(), route.excludedMiddleware(), router.getMiddleware(), router.getMiddlewareGroups())
  const ordered = orderForBindings(router, middleware)
  resolved.set(route, { router, routerRevision, routeRevision, ordered })
  return ordered
}

/**
 * Router::dispatch: match, record the current route in the request scope, then run the route middleware and the
 * action. Matching errors (404/405) are thrown for the kernel's stage to render.
 */
export async function dispatchRoute(router: BaseRouter, request: HttpRequest, container?: Container): Promise<HttpResponse> {
  const scope = currentContainer() ?? container
  if (scope === undefined) throw new RoutingError('Cannot dispatch a request: no container is available.')
  const match = findRoute(router, request)
  if ('response' in match) return match.response
  const { route, values } = match

  const state: CurrentRoute = { route, parameters: { ...values }, middleware: [] }
  scope.instance(CurrentRoute, state)

  const ordered = routeMiddleware(router, route)
  return runMiddleware(scope, request, ordered.middleware, state.middleware, () => runAction(scope, route, state.parameters), {
    at: ordered.at,
    run: async () => void Object.assign(state.parameters, await substituteBindings(router, route, values, scope)),
  })
}
