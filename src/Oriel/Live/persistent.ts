import type { Container, HttpRequest, Middleware, MiddlewareClass, MiddlewareReference, Next, Route, Router } from '@orieljs/contracts'
import { LiveError } from './errors'

/** The route middleware an update re-applies by default (config live.persistent_middleware), by alias. */
export const PERSISTENT_MIDDLEWARE = ['auth', 'verified', 'guest']

/** A route middleware after alias and group expansion: 'auth:web' → { cls: Authenticate, parameters: ['web'] }. */
export interface PersistentMiddleware {
  readonly cls: MiddlewareClass
  readonly parameters: readonly string[]
}

/**
 * What persistent middleware reads from Oriel's router beyond the Router contract: the public matching and middleware
 * methods of @orieljs/routing's BaseRouter and RouteDefinition.
 */
interface MatchingRoute extends Route {
  readonly isFallback?: boolean
  match(path: string, patterns: Readonly<Record<string, string>>, version: number): Record<string, string | undefined> | undefined
  gatherMiddleware(): MiddlewareReference[]
  excludedMiddleware(): MiddlewareReference[]
}

interface MatchingRouter extends Router {
  getRoutesByMatchOrder(): readonly MatchingRoute[]
  getPatterns(): Readonly<Record<string, string>>
  getPatternVersion(): number
  getMiddleware(): Readonly<Record<string, MiddlewareClass>>
  getMiddlewareGroups(): Record<string, MiddlewareReference[]>
}

function canMatch(router: Router): router is MatchingRouter {
  const methods = router as unknown as Record<string, unknown>
  return ['getRoutesByMatchOrder', 'getPatterns', 'getPatternVersion', 'getMiddleware', 'getMiddlewareGroups'].every((name) => typeof methods[name] === 'function')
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
 * Livewire's persistent middleware: the route that rendered the page (the component's memo path and method) is
 * matched again, and the middleware among `persistent` (aliases) that it ran are returned, to run before an update.
 * A path no route matches has none.
 */
export function persistentMiddleware(router: Router, persistent: readonly string[], method: string, path: string): PersistentMiddleware[] {
  if (!canMatch(router)) throw new LiveError("Live re-applies the page route's middleware to updates, which needs Oriel's router.")
  const routes = router.getRoutesByMatchOrder()
  if (!Array.isArray(routes) || !routes.every(isMatchingRoute)) throw new LiveError("Live re-applies the page route's middleware to updates, which needs Oriel's routes.")
  const verb = method.toUpperCase()
  const target = routePath(path)
  const patterns = router.getPatterns()
  const version = router.getPatternVersion()
  const route = routes.find((candidate) => candidate.methods.includes(verb) && candidate.match(target, patterns, version) !== undefined)
  if (route === undefined) return []
  const aliases = router.getMiddleware()
  const groups = router.getMiddlewareGroups()
  const wanted = new Set(persistent.flatMap((name) => (Object.hasOwn(aliases, name) ? [aliases[name]!] : [])))
  const excluded = new Set(expand(route.excludedMiddleware(), aliases, groups).map((entry) => entry.cls))
  const ids = new Map<MiddlewareClass, number>()
  const seen = new Set<string>()
  return expand(route.gatherMiddleware(), aliases, groups).filter((entry) => {
    if (!ids.has(entry.cls)) ids.set(entry.cls, ids.size)
    const key = `${ids.get(entry.cls)}:${entry.parameters.join(',')}`
    if (!wanted.has(entry.cls) || excluded.has(entry.cls) || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * Runs `destination` behind the middleware, built from `container` (the request scope). A middleware may answer
 * instead (a redirect) or throw (AuthenticationError): then the update never runs. Like Livewire's pipeline, the
 * `next` the middleware sees resolves to an empty Response; the update's own result is kept aside.
 */
export async function throughMiddleware<T>(container: Container, request: HttpRequest, middleware: readonly PersistentMiddleware[], destination: () => Promise<T>): Promise<T | Response> {
  let ran: { result: T } | undefined
  const run = async (index: number): Promise<Response> => {
    if (index === middleware.length) {
      ran = { result: await destination() }
      return new Response(null, { status: 204 })
    }
    const { cls, parameters } = middleware[index]!
    const instance: Middleware = container.make(cls)
    const next: Next = () => run(index + 1)
    return instance.handle(request, next, ...parameters)
  }
  const response = await run(0)
  return ran ? ran.result : response
}
