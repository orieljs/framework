import { Collection } from '@orieljs/collections'
import type { HttpRequest } from '@orieljs/contracts'
import { JsonResource, resolveValue } from './JsonResource'
import { isMissing } from './MissingValue'
import { PaginatedResourceResponse, ResourceResponse } from './ResourceResponse'
import type { ResourceClass } from './types'

/** A paginator, by its shape (Http doesn't import Database): its items, and its JSON with Laravel's page keys. */
export interface PaginatedLike<T = unknown> {
  items(): T[]
  getCollection(): Iterable<T>
  toArray(): Record<string, unknown>
}

export const isPaginated = (value: unknown): value is PaginatedLike =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as PaginatedLike).items === 'function' &&
  typeof (value as PaginatedLike).getCollection === 'function' &&
  typeof (value as PaginatedLike).toArray === 'function'

/**
 * Laravel's ResourceCollection: a list of models (or a paginator of them) as JSON. Set `collects` to the resource
 * each item is made into (Laravel's `$collects`); without it, each item keeps its own JSON. Over a paginator, the
 * response adds Laravel's `links` and `meta`.
 */
export class ResourceCollection<R extends object = JsonResource, S = unknown> extends JsonResource<S> {
  /** The resource each item is made into. An instance field, read when the items are first read. */
  collects?: ResourceClass
  #collection: Collection<R> | undefined

  /** The items, each made into `collects` (once, when first read: a subclass's field isn't set in the constructor). */
  get collection(): Collection<R> {
    if (this.#collection === undefined) {
      const resource = this.resource as unknown
      const items = isMissing(resource) || resource === null || resource === undefined ? [] : isPaginated(resource) ? resource.items() : [...(resource as Iterable<unknown>)]
      const collects = this.collects
      this.#collection = new Collection((collects === undefined ? items : items.map((item) => (item instanceof collects ? item : new collects(item)))) as R[])
    }
    return this.#collection
  }

  count(): number {
    return this.collection.count()
  }

  [Symbol.iterator](): Iterator<R> {
    return this.collection[Symbol.iterator]()
  }

  /** Each item resolved: a resource's JSON, or the item itself. */
  override toArray(request: HttpRequest): unknown[] {
    return this.collection.all().map((item) => resolveValue(item, request))
  }

  /** Over a paginator, a response with Laravel's links and meta. */
  override response(_request?: HttpRequest): ResourceResponse {
    return isPaginated(this.resource) ? new PaginatedResourceResponse(this as JsonResource) : new ResourceResponse(this as JsonResource)
  }
}
