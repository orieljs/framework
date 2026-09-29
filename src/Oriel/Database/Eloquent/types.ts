import type { Operator, Row } from '@orieljs/contracts'
import type { Expression } from '../Query/Expression'
import type { Builder } from './Builder'
import type { Model } from './Model'

/**
 * A model's attribute types. `oriel model:types` adds a phantom `$attributes?: { … }` member to each model through
 * declaration merging; without it every attribute is `unknown`.
 */
export type Attributes<M> = M extends { $attributes?: infer A } ? (unknown extends A ? Row : NonNullable<A>) : Row

/**
 * The column names a builder of M accepts: the generated attribute names plus any qualified `table.column`.
 * Without generated types, any string.
 */
export type Column<M> = M extends { $attributes?: infer A }
  ? unknown extends A
    ? string
    : (keyof NonNullable<A> & string) | `${string}.${string}`
  : string

/** A model class: constructible with no arguments, with Model's statics. */
export type ModelClass<M extends Model = Model> = (new () => M) & Omit<typeof Model, 'prototype'>

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyScope = (query: any, ...args: any[]) => unknown

/** 'scopePublished' → 'published'. */
type ScopeName<K> = K extends `scope${infer Name}` ? Uncapitalize<Name> : never

/** The local scopes of a model class as builder methods: static scopeOfType(q, type) → query.ofType(type). */
export type Scopes<C extends typeof Model> = {
  [K in keyof C as ScopeName<K>]: C[K] extends (query: never, ...args: infer A) => unknown ? (...args: A) => ModelBuilder<C> : never
}

/** Post.query(): the Eloquent builder of Post, plus Post's local scopes. */
export type ModelBuilder<C extends typeof Model> = Builder<InstanceType<C>> & Scopes<C>

/** The static scope proxy type used by generated types: Post.published(). */
export type ScopeStatic<C extends typeof Model, K extends keyof C> = C[K] extends AnyScope
  ? C[K] extends (query: never, ...args: infer A) => unknown ? (...args: A) => ModelBuilder<C> : never
  : never

/** The arguments where() accepts on a builder of M (column names are checked when types are generated). */
export type WhereArgs<M, Q> =
  | [column: Column<M> | Expression, value: unknown]
  | [column: Column<M> | Expression, operator: Operator | string, value: unknown]
  | [conditions: Row]
  | [callback: (query: Q) => unknown]

/** The names of a model's relation methods (methods returning a relation). */
export type RelationNames<M> = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [K in keyof M]: M[K] extends () => { getResults(): Promise<any> } ? K : never
}[keyof M] & string

/** The loaded value of a relation: what its getResults() resolves to (a model or null, or a Collection). */
export type RelationValue<M, K extends keyof M> = M[K] extends () => { getResults(): Promise<infer T> } ? T : never
