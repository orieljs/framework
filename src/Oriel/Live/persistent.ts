import { CurrentRoute, type Container, type HttpRequest, type Middleware, type MiddlewareClass, type MiddlewareReference, type Next, type Route, type Router } from '@orieljs/contracts'
import { LiveError } from './errors'
import { HttpResponse } from '@orieljs/support'

/** The route middleware an update re-applies by default (config live.persistent_middleware), by alias. */
export const PERSISTENT_MIDDLEWARE = ['auth', 'verified', 'guest', 'can', 'password.confirm']

/** A route middleware after alias and group expansion: 'auth:web' → { cls: Authenticate, parameters: ['web'] }. */
export interface PersistentMiddleware {
  readonly cls: MiddlewareClass
  readonly parameters: readonly string[]
}

type Values = Record<string, string | undefined>

/**
 * What persistent middleware reads from Oriel's router beyond the Router contract: the public matching, middleware
 * and binding methods of @orieljs/routing's BaseRouter and RouteDefinition.
 */
interface MatchingRoute extends Route {
  readonly isFallback?: boolean
  match(path: string, patterns: Readonly<Record<string, string>>, version: number): Values | undefined
  gatherMiddleware(): MiddlewareReference[]
  excludedMiddleware(): MiddlewareReference[]
}

interface MatchingRouter extends Router {
  getRoutesByMatchOrder(): readonly MatchingRoute[]
  getPatterns(): Readonly<Record<string, string>>
  getPatternVersion(): number
  getMiddleware(): Readonly<Record<string, MiddlewareClass>>
  getMiddlewareGroups(): Record<string, MiddlewareReference[]>
  substituteBindings(route: MatchingRoute, values: Readonly<Values>, container: Container): Promise<Record<string, unknown>>
}

const ROUTER_METHODS = ['getRoutesByMatchOrder', 'getPatterns', 'getPatternVersion', 'getMiddleware', 'getMiddlewareGroups', 'substituteBindings']

function canMatch(router: Router): router is MatchingRouter {
  const methods = router as unknown as Record<string, unknown>
  return ROUTER_METHODS.every((name) => typeof methods[name] === 'function')
}

function isMatchingRoute(route: unknown): route is MatchingRoute {
  const candidate = route as Record<string, unknown> | null
  return (
    typeof candidate === 'object' &&
    candidate !== null &&
    Array.isArray(candidate.methods) &&
    ['match', 'gatherMiddleware', 'excludedMiddleware'].every((name) => typeof candidate[name] === 'function')
  )
}

/** request.path() ('posts/1', '/') in the form routes match against ('/posts/1', ''). */
function routePath(path: string): string {
  const trimmed = path.replace(/^\/+|\/+$/g, '').replace(/\/{2,}/g, '/')
  return trimmed === '' ? '' : `/${trimmed}`
}

/** Expands aliases and groups like the router does; unknown names are skipped (the page request would have failed). */
function expand(
  references: readonly MiddlewareReference[],
  aliases: Readonly<Record<string, MiddlewareClass>>,
  groups: Readonly<Record<string, readonly MiddlewareReference[]>>,
  out: PersistentMiddleware[] = [],
  visiting = new Set<string>(),
): PersistentMiddleware[] {
  for (const reference of references) {
    if (typeof reference === 'function') {
      out.push({ cls: reference, parameters: [] })
      continue
    }
    const index = reference.indexOf(':')
    const name = index === -1 ? reference : reference.slice(0, index)
    if (index === -1 && Object.hasOwn(groups, name)) {
      if (visiting.has(name)) continue
      visiting.add(name)
      expand(groups[name]!, aliases, groups, out, visiting)
      visiting.delete(name)
    } else if (Object.hasOwn(aliases, name)) {
      out.push({ cls: aliases[name]!, parameters: index === -1 ? [] : reference.slice(index + 1).split(',') })
    }
  }
  return out
}

/**
 * The page route of an update, as Live re-checks it: the matched route and its raw parameter values, its persistent
 * middleware in the order Routing runs them, and `at`, where the route's parameters are bound (after the `auth` and
 * `guest` middleware and the `web`/`api` group's, before `verified`, `can` and the rest).
 */
export interface PersistentPass {
  readonly router: MatchingRouter
  readonly route: MatchingRoute
  readonly values: Readonly<Values>
  readonly middleware: readonly PersistentMiddleware[]
  readonly at: number
}

/**
 * Matches the page route again (the component's memo method and path) and picks the middleware among `persistent`
 * (aliases) that it ran. Undefined when no route matches: that path runs no persistent middleware (Livewire's rule).
 */
export function persistentPass(router: Router, persistent: readonly string[], method: string, path: string): PersistentPass | undefined {
  if (!canMatch(router)) throw new LiveError("Live re-applies the page route's middleware to updates, which needs Oriel's router.")
  const routes = router.getRoutesByMatchOrder()
  if (!Array.isArray(routes) || !routes.every(isMatchingRoute)) throw new LiveError("Live re-applies the page route's middleware to updates, which needs Oriel's routes.")
  const verb = method.toUpperCase()
  const target = routePath(path)
  const patterns = router.getPatterns()
  const version = router.getPatternVersion()
  let matched: { route: MatchingRoute; values: Values } | undefined
  for (const candidate of routes) {
    const values = candidate.methods.includes(verb) ? candidate.match(target, patterns, version) : undefined
    if (values !== undefined) {
      matched = { route: candidate, values }
      break
    }
  }
  if (matched === undefined) return undefined
  const { route, values } = matched
  const aliases = router.getMiddleware()
  const groups = router.getMiddlewareGroups()
  const wanted = new Set(persistent.flatMap((name) => (Object.hasOwn(aliases, name) ? [aliases[name]!] : [])))
  const excluded = new Set(expand(route.excludedMiddleware(), aliases, groups).map((entry) => entry.cls))
  const ids = new Map<MiddlewareClass, number>()
  const seen = new Set<string>()
  const middleware = expand(route.gatherMiddleware(), aliases, groups).filter((entry) => {
    if (!ids.has(entry.cls)) ids.set(entry.cls, ids.size)
    const key = `${ids.get(entry.cls)}:${entry.parameters.join(',')}`
    if (!wanted.has(entry.cls) || excluded.has(entry.cls) || seen.has(key)) return false
    seen.add(key)
    return true
  })
  // Routing's order around binding (orderForBindings): auth, guest and the web/api group's middleware first.
  const early = new Set<MiddlewareClass>(expand(['web', 'api'], aliases, groups).map((entry) => entry.cls))
  for (const name of ['auth', 'guest']) if (Object.hasOwn(aliases, name)) early.add(aliases[name]!)
  const before = middleware.filter((entry) => early.has(entry.cls))
  const after = middleware.filter((entry) => !early.has(entry.cls))
  return { router, route, values, middleware: [...before, ...after], at: before.length }
}

/**
 * Livewire's persistent middleware: the middleware among `persistent` (aliases) that the page route (the component's
 * memo path and method) ran, in the order an update runs them. A path no route matches has none.
 */
export function persistentMiddleware(router: Router, persistent: readonly string[], method: string, path: string): PersistentMiddleware[] {
  return [...(persistentPass(router, persistent, method, path)?.middleware ?? [])]
}

/** The current route of `container`, or undefined. */
function currentRoute(container: Container): CurrentRoute | undefined {
  if (!container.bound(CurrentRoute)) return undefined
  try {
    return container.make(CurrentRoute)
  } catch {
    return undefined
  }
}

/**
 * Runs `destination` behind the pass's middleware, built from `container` (the request scope), with the page route
 * bound between them as Routing binds it. While they run, the scope's CurrentRoute is the page route with its
 * parameters (raw, then bound), so `request.route('post')` gives `can:update,post` the model. The update's own
 * CurrentRoute is back before `destination` runs, and after a middleware throws. A middleware may answer instead (a
 * redirect) or throw (401, 403, a missing model's 404): then the update never runs. Like Livewire's pipeline, the
 * `next` the middleware sees resolves to an empty Response; the update's own result is kept aside.
 */
export async function throughMiddleware<T>(container: Container, request: HttpRequest, pass: PersistentPass, destination: () => Promise<T>): Promise<T | HttpResponse> {
  const original = currentRoute(container)
  const page: CurrentRoute = { route: pass.route, parameters: { ...pass.values }, middleware: [] }
  let swapped = false
  const show = () => {
    container.instance(CurrentRoute, page)
    swapped = true
  }
  const restore = () => {
    if (!swapped) return
    if (original === undefined) container.forgetInstance(CurrentRoute)
    else container.instance(CurrentRoute, original)
    swapped = false
  }
  let ran: { result: T } | undefined
  const run = async (index: number): Promise<HttpResponse> => {
    if (index === pass.at) Object.assign(page.parameters, await pass.router.substituteBindings(pass.route, pass.values, container))
    if (index === pass.middleware.length) {
      restore()
      ran = { result: await destination() }
      return new HttpResponse(null, { status: 204 })
    }
    const { cls, parameters } = pass.middleware[index]!
    const instance: Middleware = container.make(cls)
    const next: Next = () => run(index + 1)
    return HttpResponse.from(await instance.handle(request, next, ...parameters))
  }
  show()
  try {
    const response = await run(0)
    return ran ? ran.result : response
  } finally {
    restore()
  }
}
