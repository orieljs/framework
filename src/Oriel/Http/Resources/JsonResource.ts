import { ConfigRepository, HttpRequest as HttpRequestToken, type HttpRequest, type HttpResponse, type Responsable } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { serializeDate, Str } from '@orieljs/support'
import { IncomingRequest } from '../IncomingRequest'
import { isMissing, MissingValue } from './MissingValue'
import { ResourceResponse } from './ResourceResponse'
import type { PaginatedOf, RelationNamesOf, RelationValueOf, ResourceBody, ResourceClass, ResourceJson, ResourceOf } from './types'
import type { AnonymousResourceCollection } from './AnonymousResourceCollection'

/** AnonymousResourceCollection extends JsonResource, so it registers itself here rather than being imported. */
export const anonymousCollection: { Class: new (resource: unknown, collects: ResourceClass) => unknown } = {
  Class: undefined as never,
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) return false
  const prototype = Object.getPrototypeOf(value) as unknown
  return prototype === Object.prototype || prototype === null
}

/** The current request, else (in a command, a job) one for APP_URL, as Laravel's console request. */
export function resourceRequest(): HttpRequest {
  const container = currentContainer()
  if (container?.bound(HttpRequestToken)) {
    try {
      return container.make(HttpRequestToken)
    } catch {
      // Bound for requests only: fall through to APP_URL.
    }
  }
  const url = container?.bound(ConfigRepository) ? container.make(ConfigRepository).get<string>('app.url', '') : ''
  return new IncomingRequest(new Request(url || 'http://localhost'))
}

/** A value to leave out: a MissingValue, or a resource (or collection) made from one. */
const leftOut = (value: unknown): boolean => isMissing(value) || (value instanceof JsonResource && isMissing(value.resource))

/** toArray()'s value as JSON-ready data: MissingValue keys removed, nested resources resolved, dates as models' are. */
export function resolveValue(value: unknown, request: HttpRequest): unknown {
  if (value instanceof JsonResource) return value.resource === null || value.resource === undefined ? null : value.resolve(request)
  if (value instanceof Date) return serializeDate(value)
  if (Array.isArray(value)) return value.filter((item) => !leftOut(item)).map((item) => resolveValue(item, request))
  if (isPlainObject(value)) {
    const resolved: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value)) if (!leftOut(item)) resolved[key] = resolveValue(item, request)
    return resolved
  }
  return value
}

/**
 * Laravel's JsonResource: turns a model (or any value) into the JSON an API answers with. Override `toArray(request)`
 * to choose the keys, reading the model as `this.resource`: `return { id: this.resource.id, name: this.resource.name }`.
 * `when()`, `mergeWhen()` and `whenLoaded()` add keys only when they apply.
 */
export class JsonResource<T = unknown> implements Responsable {
  /**
   * The key the JSON is wrapped in (Laravel's `$wrap`): `data`, or none after `withoutWrapping()`. Set on the class it's
   * called on, so `JsonResource.withoutWrapping()` changes it for every resource.
   */
  static wrapper: string | null = 'data'

  /** additional()'s keys, beside the data. */
  #additional: Record<string, unknown> = {}

  constructor(readonly resource: T) {}

  /**
   * A resource of this class: `PostResource.make(post)`, or `make(this.whenLoaded('post'))`. A null resource resolves
   * to null when nested, as a belongsTo that found nothing.
   */
  static make<C extends ResourceClass, const V extends ResourceOf<C> | MissingValue | null>(this: C, resource: V): InstanceType<C> & { readonly $resource?: V } {
    return new this(resource) as InstanceType<C> & { readonly $resource?: V }
  }

  /**
   * A collection of resources of this class: `PostResource.collection(posts)`, of a list, a collection or a paginator
   * (which adds Laravel's links and meta), or `collection(this.whenLoaded('posts'))`.
   */
  static collection<C extends ResourceClass, S extends Iterable<ResourceOf<C>> | PaginatedOf<ResourceOf<C>> | MissingValue>(
    this: C,
    resource: S,
  ): AnonymousResourceCollection<InstanceType<C>, S> {
    return new anonymousCollection.Class(resource, this) as AnonymousResourceCollection<InstanceType<C>, S>
  }

  /** Laravel's static wrap(): the key the JSON goes in, for this class and those that don't set their own. */
  static wrap(key: string): void {
    this.wrapper = key
  }

  /** Laravel's withoutWrapping(): the JSON goes bare. `JsonResource.withoutWrapping()` does it for every resource. */
  static withoutWrapping(): void {
    this.wrapper = null
  }

  /** @internal The wrapper key of this resource's class. */
  wrapperKey(): string | null {
    return (this.constructor as typeof JsonResource).wrapper
  }

  /** Top-level keys beside the data (Laravel's $additional): `PostResource.make(post).additional({ meta: { … } })`. */
  additional<A extends Record<string, unknown>>(data: A): this & { readonly $additional?: A } {
    this.#additional = data
    return this as this & { readonly $additional?: A }
  }

  /** @internal additional()'s keys. */
  getAdditional(): Record<string, unknown> {
    return this.#additional
  }

  /** Laravel's with(): top-level keys beside the data, for every response of this resource. None by default. */
  with(_request: HttpRequest): Record<string, unknown> {
    return {}
  }

  /** Laravel's withResponse(): change the response before it is sent (set a header). */
  withResponse(_request: HttpRequest, _response: HttpResponse): void {}

  /** The response, to change its status or headers: `PostResource.make(post).response().setStatusCode(202)`. */
  response(_request?: HttpRequest): ResourceResponse {
    return new ResourceResponse(this as JsonResource)
  }

  /** What toResponse() sends, as an object: what an Inertia page gets for a resource prop (inertia-laravel's getData()). */
  toResponseBody(request: HttpRequest = resourceRequest()): ResourceBody<this> {
    return this.response(request).body(request) as ResourceBody<this>
  }

  /** The JSON response: the data in its wrapper key, with()'s and additional()'s keys beside it. */
  toResponse(request: HttpRequest): Promise<HttpResponse> {
    return this.response(request).toResponse(request)
  }

  /** The keys of the resource's JSON. By default the resource's own toArray(), the object itself, or {} for null. */
  toArray(_request: HttpRequest): unknown {
    const resource = this.resource as unknown
    if (resource === null || resource === undefined) return {}
    if (typeof (resource as { toArray?: unknown }).toArray === 'function') return (resource as { toArray(): unknown }).toArray()
    return resource
  }

  /** toArray(), with its MissingValue keys removed and its nested resources resolved. */
  resolve(request: HttpRequest = resourceRequest()): unknown {
    return resolveValue(this.toArray(request), request)
  }

  /** The resolved JSON, unwrapped (Laravel's jsonSerialize()): what JSON.stringify() of a resource gives. */
  toJSON<Self extends JsonResource<unknown>>(this: Self): ResourceJson<Self> {
    return this.resolve() as ResourceJson<Self>
  }

  /** `value` when the condition holds, else `fallback`, else nothing (the key is left out). A function is called. */
  protected when<V>(condition: unknown, value: V | (() => V)): V | MissingValue
  protected when<V, D>(condition: unknown, value: V | (() => V), fallback: D | (() => D)): V | D
  protected when(condition: unknown, value: unknown, ...fallback: unknown[]): unknown {
    if (condition) return typeof value === 'function' ? (value as () => unknown)() : value
    if (fallback.length > 0) return typeof fallback[0] === 'function' ? (fallback[0] as () => unknown)() : fallback[0]
    return new MissingValue()
  }

  /**
   * A relation when it is loaded, else nothing (the key is left out): `UserResource.make(this.whenLoaded('user'))`.
   * With a function, what it returns for the loaded models (null when the relation loaded null), else `fallback`.
   */
  protected whenLoaded<K extends RelationNamesOf<T>>(relation: K): RelationValueOf<T, K> | MissingValue
  protected whenLoaded<K extends RelationNamesOf<T>, V, D = MissingValue>(
    relation: K,
    value: (loaded: NonNullable<RelationValueOf<T, K>>) => V,
    fallback?: D | (() => D),
  ): V | null | D
  protected whenLoaded(relation: string, ...rest: unknown[]): unknown {
    const model = this.resource as { relationLoaded?(name: string): boolean; getRelation?(name: string): unknown } | null | undefined
    const loaded = typeof model?.relationLoaded === 'function' && model.relationLoaded(relation)
    if (!loaded) return rest.length >= 2 ? (typeof rest[1] === 'function' ? (rest[1] as () => unknown)() : rest[1]) : new MissingValue()
    const value = model.getRelation!(relation)
    if (rest.length === 0) return value
    if (value === null || value === undefined) return null
    return (rest[0] as (loaded: unknown) => unknown)(value)
  }

  /** `<relation>_count` when withCount() or loadCount() set it, else nothing; with a function, what it returns for it. */
  protected whenCounted(relation: string): number | MissingValue
  protected whenCounted<V, D = MissingValue>(relation: string, value: (count: number) => V, fallback?: D | (() => D)): V | null | D
  protected whenCounted(relation: string, ...rest: unknown[]): unknown {
    const attributes = (this.resource as { getAttributes?(): Record<string, unknown> } | null | undefined)?.getAttributes?.() ?? {}
    // Laravel's snake()->finish('_count'): a name that already ends in _count (an alias) is used as it is.
    const key = Str.finish(Str.snake(relation), '_count')
    if (!Object.hasOwn(attributes, key)) return rest.length >= 2 ? (typeof rest[1] === 'function' ? (rest[1] as () => unknown)() : rest[1]) : new MissingValue()
    const count = attributes[key] === null ? null : Number(attributes[key])
    if (rest.length === 0) return count
    if (count === null) return null
    return (rest[0] as (count: number) => unknown)(count)
  }

  /** The values when the condition holds, else none, for an object spread: `...this.mergeWhen(admin, { secret })`. */
  protected mergeWhen<V extends object>(condition: unknown, value: V | (() => V)): Partial<V> {
    if (!condition) return {}
    return typeof value === 'function' ? (value as () => V)() : value
  }
}
