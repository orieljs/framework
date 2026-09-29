import type { Class, RouteModelResolver } from '@orieljs/contracts'
import { Model } from './Eloquent/Model'
import { LogicError, ModelNotFoundError } from './errors'
import type { ModelRegistry } from './ModelRegistry'

/**
 * Route model binding for the router: {post} → Post (StudlyCase of the parameter, from the app/Models registry),
 * {post:slug} → Post where slug = value, Route.model('author', User) → resolveExplicit(User, …).
 * Named RouteModelResolverImpl so it never shadows the RouteModelResolver token.
 */
export class RouteModelResolverImpl implements RouteModelResolver {
  constructor(private readonly registry: ModelRegistry) {}

  /** undefined when no model is called `parameter` (the router keeps the string); throws ModelNotFoundError (404) when the row is missing. */
  async resolve(parameter: string, value: string, field?: string): Promise<unknown | undefined> {
    const model = this.registry.resolve(parameter)
    if (!model) return undefined
    return this.resolveExplicit(model, value, field)
  }

  /** The model of `model` whose route key (or `field`) equals value; ModelNotFoundError (404) when there is none. */
  async resolveExplicit(model: Class<unknown>, value: string, field?: string): Promise<unknown> {
    if (!(model.prototype instanceof Model)) throw new LogicError(`Route model binding needs a Model class; [${model.name}] isn't one.`)
    const cls = model as unknown as typeof Model
    const found = await cls.prototypeInstance().resolveRouteBinding(value, field)
    if (!found) throw new ModelNotFoundError(cls.name, [value])
    return found
  }
}
