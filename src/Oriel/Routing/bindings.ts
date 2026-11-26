import { RouteModelResolver, type Container, type MiddlewareClass } from '@orieljs/contracts'
import { BindingResolutionError } from '@orieljs/container'
import { Str } from '@orieljs/support'
import type { BaseRouter } from './BaseRouter'
import { RouteModelNotFoundError } from './errors'
import { resolveMiddleware, type ResolvedMiddleware } from './middleware'
import type { RouteDefinition } from './RouteDefinition'

/**
 * Laravel's $middlewarePriority around SubstituteBindings: the `web`/`api` group middleware and the `auth`/`guest`
 * aliases run before binding, then `throttle` (so a throttled request does no lookup, and a missing model's 404
 * counts toward the limit), every other route middleware after it (so `can:` sees the models, and a guest is
 * redirected before any lookup). Returns the middleware in that order (stable within each part) and the index
 * where the binding stage runs.
 */
export function orderForBindings(
  router: BaseRouter,
  middleware: readonly ResolvedMiddleware[],
): { middleware: ResolvedMiddleware[]; at: number } {
  const aliases = router.getMiddleware()
  const groups = router.getMiddlewareGroups()
  const early = new Set<MiddlewareClass>()
  const throttle = Object.hasOwn(aliases, 'throttle') ? aliases['throttle'] : undefined
  for (const name of ['auth', 'guest']) if (Object.hasOwn(aliases, name)) early.add(aliases[name]!)
  for (const group of ['web', 'api']) {
    try {
      for (const entry of resolveMiddleware([group], [], aliases, groups)) early.add(entry.cls)
    } catch {
      // A group naming an unknown alias fails the routes that use it, when they resolve their middleware.
    }
  }
  const isThrottle = (entry: ResolvedMiddleware) => throttle !== undefined && entry.cls === throttle
  const before = middleware.filter((entry) => early.has(entry.cls) && !isThrottle(entry))
  const throttled = middleware.filter(isThrottle)
  const after = middleware.filter((entry) => !early.has(entry.cls) && !isThrottle(entry))
  return { middleware: [...before, ...throttled, ...after], at: before.length + throttled.length }
}

/**
 * Laravel's SubstituteBindings, run as a route stage (see orderForBindings), in URI order:
 * 1. Route.bind(name, fn): the callback's result, whatever it is
 * 2. Route.model(name, Model): RouteModelResolver.resolveExplicit(); nothing found → 404
 * 3. implicit: RouteModelResolver.resolve(name, value, field); undefined keeps the string, null → 404
 * Missing optional parameters stay undefined. Without a resolver, implicit binding is skipped.
 */
export async function substituteBindings(
  router: BaseRouter,
  route: RouteDefinition,
  values: Readonly<Record<string, string | undefined>>,
  container: Container,
): Promise<Record<string, unknown>> {
  const resolver = container.bound(RouteModelResolver) ? container.make(RouteModelResolver) : undefined
  const bound: Record<string, unknown> = {}
  for (const { name, field } of route.parameters) {
    const value = values[name]
    if (value === undefined) {
      bound[name] = undefined
      continue
    }
    const binder = router.getBinder(name)
    if (binder !== undefined) {
      bound[name] = await binder(value)
      continue
    }
    const model = router.getModel(name)
    if (model !== undefined) {
      if (resolver === undefined) {
        throw new BindingResolutionError(
          `Route.model('${name}', ${model.name}) needs a RouteModelResolver. Is the Database service provider registered?`,
        )
      }
      const found = await resolver.resolveExplicit(model, value, field)
      if (found === null || found === undefined) throw new RouteModelNotFoundError(model.name, value)
      bound[name] = found
      continue
    }
    if (resolver !== undefined) {
      const found = await resolver.resolve(name, value, field)
      if (found === null) throw new RouteModelNotFoundError(Str.studly(name), value)
      bound[name] = found === undefined ? value : found
      continue
    }
    bound[name] = value
  }
  return bound
}
