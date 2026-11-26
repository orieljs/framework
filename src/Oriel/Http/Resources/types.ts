import type { MissingValue } from './MissingValue'

/**
 * JsonResource or a subclass of it, made from its resource. Typed as any class made from one value: checking a resource
 * class against JsonResource would read its toArray()'s type, which two resources using each other are still inferring.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ResourceClass = new (resource: any) => object

/** What a resource class is made from. */
export type ResourceOf<C> = C extends new (resource: infer T) => unknown ? T : never

type Simplify<T> = { [K in keyof T]: T[K] } & {}

/** A resource, by its shape. */
interface ResourceLike {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  resolve(request?: any): unknown
  wrapperKey(): string | null
}

/** What a resource was made from: make()'s value (kept in the phantom `$resource`), else its `resource`. */
type SourceOf<R> = '$resource' extends keyof R
  ? R extends { readonly $resource?: infer S }
    ? S
    : never
  : R extends { readonly resource: infer S }
    ? S
    : never

/** Whether a value is a resource made from something that may be a MissingValue (its key is then left out). */
type MayBeMissing<V> = V extends ResourceLike ? (unknown extends SourceOf<V> ? false : MissingValue extends SourceOf<V> ? true : false) : false

/** A value as it is in a resource's JSON: dates as text, nested resources as their JSON, MissingValue gone. */
export type JsonValue<V> = V extends MissingValue
  ? never
  : V extends Date
    ? string
    : V extends ResourceLike
      ? ResourceJson<V> | (unknown extends SourceOf<V> ? never : null extends SourceOf<V> ? null : never)
      : V extends readonly (infer E)[]
        ? JsonValue<E>[]
        : V extends { toJSON(): infer J }
          ? J
          : V extends object
            ? JsonObject<V>
            : V

/** Whether an object's key may be left out: its value may be a MissingValue, or a resource made from one. */
type Optional<V> = MissingValue extends V ? true : MayBeMissing<V> extends true ? true : false

/** An object as it is in a resource's JSON: a key that may be left out is optional. */
type JsonObject<O> = Simplify<
  { [K in keyof O as Optional<O[K]> extends true ? never : K]: JsonValue<O[K]> } & {
    [K in keyof O as Optional<O[K]> extends true ? K : never]?: JsonValue<O[K]>
  }
>

/** An item of a collection, as JSON. */
type ItemJson<I> = I extends ResourceLike ? ResourceJson<I> : JsonValue<I>

/**
 * A resource's JSON, typed from what its toArray() returns: MissingValue keys optional, nested resources, collections
 * and dates as JSON. A collection that keeps the base toArray() is a list of its items' JSON.
 */
export type ResourceJson<R> = R extends { readonly collection: { all(): Array<infer I> } }
  ? // eslint-disable-next-line @typescript-eslint/no-explicit-any
    R extends { toArray(request: any): infer A }
    ? unknown[] extends A
      ? ItemJson<I>[]
      : JsonValue<A>
    : ItemJson<I>[]
  : // eslint-disable-next-line @typescript-eslint/no-explicit-any
    R extends { toArray(request: any): infer A }
    ? JsonValue<A>
    : unknown

/** Laravel's pagination links. */
export interface ResourceLinks {
  first: string | null
  last: string | null
  prev: string | null
  next: string | null
}

/** The meta of a length-aware paginator (paginate()). */
export interface LengthAwareMeta {
  current_page: number
  from: number | null
  last_page: number
  links: Array<{ url: string | null; label: string; active: boolean }>
  path: string
  per_page: number
  to: number | null
  total: number
}

/** The meta of a simple paginator (simplePaginate()). */
export interface SimpleMeta {
  current_page: number
  current_page_url: string
  from: number | null
  path: string
  per_page: number
  to: number | null
}

/** The meta of a cursor paginator (cursorPaginate()). */
export interface CursorMeta {
  path: string
  per_page: number
  next_cursor: string | null
  prev_cursor: string | null
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** A collection's links and meta, when it holds a paginator. */
type PaginationOf<R> = R extends { readonly collection: unknown; readonly resource: infer S }
  ? S extends { items(): any[]; total(): number; lastPage(): number }
    ? { links: ResourceLinks; meta: LengthAwareMeta }
    : S extends { items(): any[]; getCursorName(): string }
      ? { links: ResourceLinks; meta: CursorMeta }
      : S extends { items(): any[]; getPageName(): string }
        ? { links: ResourceLinks; meta: SimpleMeta }
        : unknown
  : unknown
/* eslint-enable @typescript-eslint/no-explicit-any */

/** additional()'s keys. */
type AdditionalOf<R> = '$additional' extends keyof R ? (R extends { readonly $additional?: infer A } ? A : unknown) : unknown

/**
 * What toResponse() sends: `{ data: ResourceJson<R> }`, links and meta over a paginator, and additional()'s keys. The
 * data key is `data`, the default wrapper (withoutWrapping() changes it when the app runs, not in the types).
 */
export type ResourceBody<R> = Simplify<{ data: ResourceJson<R> } & PaginationOf<R> & AdditionalOf<R>>

/** A paginator of T, by its shape. */
export interface PaginatedOf<T> {
  items(): T[]
  getCollection(): Iterable<T>
  toArray(): Record<string, unknown>
}

/** The names of a model's relation methods, as Database's RelationNames (Http reads models by their shape). */
export type RelationNamesOf<T> = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [K in keyof T]: T[K] extends () => { getResults(): Promise<any> } ? K : never
}[keyof T] &
  string

/** A loaded relation's value: what its getResults() resolves to (a model or null, or a collection). */
export type RelationValueOf<T, K> = K extends keyof T ? (T[K] extends () => { getResults(): Promise<infer V> } ? V : never) : never
