import {
  ExceptionHandler,
  PipelineFactory,
  type Container,
  type HttpRequest,
  type Middleware,
  type MiddlewareClass,
  type MiddlewareReference,
  type OrielError,
} from '@orieljs/contracts'
import { HttpResponse } from '@orieljs/support'
import { RoutingError } from './errors'
import { toResponse } from './toResponse'

/** A middleware reference after alias and group expansion: 'throttle:60,1' → { cls: Throttle, parameters: ['60', '1'] }. */
export interface ResolvedMiddleware {
  readonly cls: MiddlewareClass
  readonly parameters: readonly string[]
}

/** A string middleware that is neither an alias nor a group. */
export class MiddlewareNotFoundError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'MiddlewareNotFoundError'
  constructor(readonly middleware: string) {
    super(
      `Middleware [${middleware}] is not defined. Register it with Route.aliasMiddleware() or ` +
        `withMiddleware((m) => m.alias({ ... })).`,
    )
  }
}

function expand(
  references: readonly MiddlewareReference[],
  aliases: Readonly<Record<string, MiddlewareClass>>,
  groups: Readonly<Record<string, readonly MiddlewareReference[]>>,
  visiting: Set<string>,
  out: ResolvedMiddleware[],
): void {
  for (const reference of references) {
    if (typeof reference === 'function') {
      out.push({ cls: reference, parameters: [] })
      continue
    }
    const index = reference.indexOf(':')
    const name = index === -1 ? reference : reference.slice(0, index)
    const parameters = index === -1 ? [] : reference.slice(index + 1).split(',')
    if (index === -1 && Object.hasOwn(groups, name)) {
      if (visiting.has(name)) throw new RoutingError(`Middleware group [${name}] includes itself.`)
      visiting.add(name)
      expand(groups[name]!, aliases, groups, visiting, out)
      visiting.delete(name)
      continue
    }
    if (!Object.hasOwn(aliases, name)) throw new MiddlewareNotFoundError(reference)
    out.push({ cls: aliases[name]!, parameters })
  }
}

/**
 * Expands aliases and groups (recursively), drops anything `excluded` resolves to (withoutMiddleware), and
 * removes duplicates (same class and parameters), keeping the first occurrence like Laravel's uniqueMiddleware.
 */
export function resolveMiddleware(
  references: readonly MiddlewareReference[],
  excluded: readonly MiddlewareReference[],
  aliases: Readonly<Record<string, MiddlewareClass>>,
  groups: Readonly<Record<string, readonly MiddlewareReference[]>>,
): ResolvedMiddleware[] {
  const all: ResolvedMiddleware[] = []
  expand(references, aliases, groups, new Set(), all)
  const skipped: ResolvedMiddleware[] = []
  expand(excluded, aliases, groups, new Set(), skipped)
  const skippedClasses = new Set(skipped.map((entry) => entry.cls))
  const seen = new Set<string>()
  const classIds = new Map<MiddlewareClass, number>()
  return all.filter((entry) => {
    if (skippedClasses.has(entry.cls)) return false
    if (!classIds.has(entry.cls)) classIds.set(entry.cls, classIds.size)
    const key = `${classIds.get(entry.cls)}:${entry.parameters.join(',')}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * Renders an error as a Response through the bound ExceptionHandler (reporting it first), like Laravel's
 * Routing\Pipeline::handleException. Without a handler the error is rethrown.
 */
export async function renderError(container: Container, request: HttpRequest, error: unknown): Promise<HttpResponse> {
  if (!container.bound(ExceptionHandler)) throw error
  const handler = container.make(ExceptionHandler)
  await handler.report(error)
  return HttpResponse.from(await handler.render(request, error))
}

/**
 * Converts a stage's result, and renders a thrown error at this stage. A middleware stage must return something
 * (Laravel's "Middleware must return a Response."); only the action's nothing becomes a 204.
 */
async function guard(
  container: Container,
  request: HttpRequest,
  run: () => Promise<unknown>,
  stage: 'middleware' | 'action' = 'middleware',
): Promise<HttpResponse> {
  try {
    const result = await run()
    if (result instanceof HttpResponse) return result
    if (result instanceof Response) return HttpResponse.from(result)
    if (stage === 'middleware' && (result === undefined || result === null)) {
      throw new RoutingError('Middleware must return a Response.')
    }
    return await toResponse(request, result)
  } catch (error) {
    return renderError(container, request, error)
  }
}

/** An extra pipeline stage that runs before `middleware[at]` (route model binding uses it). */
export interface RouteStage {
  readonly at: number
  run(request: HttpRequest): Promise<void>
}

type RoutePipe = (passable: HttpRequest, next: (passable: HttpRequest) => Promise<unknown>) => Promise<HttpResponse>

/**
 * Sends the request through the middleware (built from `container`, the request scope) to `destination`.
 * Every stage converts its own errors into a response, so outer middleware always get a Response back.
 * Built instances are pushed onto `instances` (for terminate()). `stage`, when given, runs at its position.
 */
export async function runMiddleware(
  container: Container,
  request: HttpRequest,
  middleware: readonly ResolvedMiddleware[],
  instances: Middleware[],
  destination: (request: HttpRequest) => Promise<unknown>,
  stage?: RouteStage,
): Promise<HttpResponse> {
  const pipes: RoutePipe[] = middleware.map(({ cls, parameters }) => {
    const instance = container.make(cls)
    instances.push(instance)
    return (passable, next) =>
      guard(container, passable, () => instance.handle(passable, next as (r: HttpRequest) => Promise<HttpResponse>, ...parameters))
  })
  if (stage !== undefined) {
    pipes.splice(stage.at, 0, (passable, next) =>
      guard(container, passable, async () => {
        await stage.run(passable)
        return next(passable)
      }),
    )
  }
  return container
    .make(PipelineFactory)
    .make<HttpRequest>()
    .send(request)
    .through(pipes)
    .then((passable) => guard(container, passable, () => destination(passable), 'action'))
}
