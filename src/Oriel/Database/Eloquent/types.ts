import type { Operator, Row } from '@orieljs/contracts'
import type { Expression } from '../Query/Expression'
import type { Builder, RelationConstraint } from './Builder'
import type { Model } from './Model'

/** A model key of a known type: find() with one gives a model (or undefined), never a collection. */
export type ModelKey = string | number | bigint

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

/**
 * The local scopes of a model class as builder methods: static scopeOfType(q, type) → query.ofType(type). `M` is the
 * model type the builder gives (with what with() loads), kept through each scope; `$modelClass` lets with() find C.
 */
export type Scopes<C extends typeof Model, M extends Model = InstanceType<C>> = {
  [K in keyof C as ScopeName<K>]: C[K] extends (query: never, ...args: infer A) => unknown ? (...args: A) => ModelBuilder<C, M> : never
} & { readonly $modelClass?: C }

/** Post.query(): the Eloquent builder of Post (or of `M`, Post with what with() loads), plus Post's local scopes. */
export type ModelBuilder<C extends typeof Model, M extends Model = InstanceType<C>> = Builder<M> & Scopes<C, M>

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

/** A model's own members: Model's are left out (none is a relation or a mutator, and reading them would loop). */
type OwnKeys<M> = Exclude<keyof M, keyof Model>

/** The names of a model's relation methods (methods returning a relation). */
export type RelationNames<M> = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [K in OwnKeys<M>]: M[K] extends () => { getResults(): Promise<any> } ? K : never
}[OwnKeys<M>] & string

/** The loaded value of a relation: what its getResults() resolves to (a model or null, or a Collection). */
export type RelationValue<M, K extends keyof M> = M[K] extends () => { getResults(): Promise<infer T> } ? T : never

/**
 * A model whose type has no generated attributes, or that is a type parameter (`this` inside its own methods, a helper's
 * `M extends Model`): its writes and loads take any attributes and relations, as before typed writes. The checked
 * signatures come first; overloads whose `this` is one of these take what they can't decide.
 */
export type UntypedModel = Model & { readonly $attributes?: undefined }

/** Whether `oriel model:types` generated M's attributes: only then are its writes checked. */
export type HasGeneratedTypes<M> = M extends { $attributes?: infer A } ? (unknown extends A ? false : true) : false

/**
 * What a write takes for an attribute typed T: T, nothing, an expression written as SQL (`raw('votes + 1')`), or what
 * Oriel turns into T when it saves (a date's text or timestamp, a number's text, a string's number or date, 0/1 for a
 * boolean).
 */
export type WriteValue<T> =
  | T
  | undefined
  | Expression
  | (Date extends T ? string | number : never)
  | (number extends T ? string | bigint : never)
  | (string extends T ? number | bigint | Date : never)
  | (boolean extends T ? 0 | 1 | '0' | '1' : never)

/** 'FirstName' → 'first_name'. */
type SnakeCase<S extends string> = S extends `${infer Head}${infer Rest}`
  ? `${Head extends Lowercase<Head> ? Head : `_${Lowercase<Head>}`}${SnakeCase<Rest>}`
  : S

/** 'setFirstNameAttribute' → 'first_name'. */
type MutatorKey<K> = K extends `set${infer Name}Attribute` ? SnakeCase<Uncapitalize<Name>> : never

/** A model's public set mutators, by the attribute name they set, each with the value it takes. */
type Setters<M> = {
  [S in OwnKeys<M> & string as M[S] extends (...args: never[]) => unknown ? MutatorKey<S> : never]: M[S] extends (value: infer V, ...args: never[]) => unknown ? V : unknown
}

/** The keys a write of M takes: its attribute names, and the snake_case names of its public `set<Name>Attribute()`. */
export type WritableKey<M> = (keyof Attributes<M> & string) | (keyof Setters<M> & string)

/** What `model:types` says a write takes beyond a column's read type (`$writes`): a boolean for a tinyint(1), a Date for a timestamp cast. */
type WriteExtras<M> = M extends { $writes?: infer W } ? NonNullable<W> : Record<never, never>

/** The type a write gives a key: the attribute's (and its `$writes` extra), or what its set mutator takes. */
type WriteType<M, K> = K extends keyof Attributes<M>
  ? Attributes<M>[K] | (K extends keyof WriteExtras<M> ? WriteExtras<M>[K] : never)
  : K extends keyof Setters<M>
    ? Setters<M>[K]
    : never

/**
 * What a write of M (create(), fill(), update(), …) takes for the attributes T: any `Row` when M has no generated
 * types, or when T has an index signature (keys known only at run time); else each key a `WritableKey<M>` and each
 * value its `WriteValue`, unless it is typed `unknown` (a validated field with no type rule). Every write is partial.
 */
export type WriteAttributes<M, T = Row> = string extends keyof T
  ? Row
  : HasGeneratedTypes<M> extends true
    ? { [K in keyof T]: K extends WritableKey<M> ? WriteCheck<T[K], WriteValue<WriteType<M, K>>> : never }
    : Row

/**
 * The first argument of firstOrCreate(), firstOrNew(), updateOrCreate() and createOrFirst(): a search, then a write, so
 * each key a column (a set mutator's key isn't one) and each value its `WriteValue`, an `unknown` one accepted.
 */
export type SearchAttributes<M, T = Row> = string extends keyof T
  ? Row
  : HasGeneratedTypes<M> extends true
    ? { [K in keyof T]: K extends keyof Attributes<M> & string ? WriteCheck<T[K], WriteValue<WriteType<M, K>>> : never }
    : Row

/**
 * A value that fits is kept as it is (an enum member stays one: intersected with its literal it would be `never`), an
 * `unknown` one too; any other value is held to what fits.
 */
type WriteCheck<V, Fits> = unknown extends V ? V : V extends Fits ? V : Fits

/** The model a relation method reaches. */
type RelatedOf<M, K> = K extends keyof M ? (M[K] extends () => { getRelated(): infer R } ? R : never) : never

type Shallower = [never, 0, 1, 2]

/**
 * A model's relation paths, `'comments'` or `'comments.article'`: each segment a relation of the model before it, three
 * deep. Deeper, or below a model without generated types, any string; a model without them takes any string.
 */
export type RelationPath<M, Depth extends number = 3> = [Depth] extends [never]
  ? string
  : HasGeneratedTypes<M> extends true
    ? { [K in RelationNames<M>]: K | `${K}.${RelationPath<RelatedOf<M, K>, Shallower[Depth]>}` }[RelationNames<M>]
    : string

/** A name with()/load() take: a relation path, optionally with its columns (`'comments:id,body'`). */
export type EagerLoadName<M> = HasGeneratedTypes<M> extends true ? RelationPath<M> | `${RelationPath<M>}:${string}` : string

/** A name withCount() and the other aggregates take: a relation, optionally aliased (`'comments as approved_count'`). */
export type AggregateName<M> = HasGeneratedTypes<M> extends true ? RelationNames<M> | `${RelationNames<M>} as ${string}` : string

/** with('author'), with(['author', 'comments.user']), with({ comments: (q) => q.latest() }), with('author:id,name'). */
export type EagerLoadSpec<M = Model> =
  | EagerLoadName<M>
  | readonly EagerLoadName<M>[]
  | { readonly [K in EagerLoadName<M>]?: RelationConstraint }

/** @internal What the methods taking eager-load specs read at run time. */
export type LooseSpec = string | readonly string[] | Readonly<Record<string, RelationConstraint | undefined>>

/** A name checked against the allowed ones: kept when it is one, or when it is typed `string`; else the allowed ones. */
type CheckName<N, Allowed> = string extends N ? N : N extends Allowed ? N : Allowed

/** One spec checked against the names a method allows: a name, a list of names, or an object keyed by them. */
type CheckSpec<S, Allowed> = S extends string
  ? CheckName<S, Allowed>
  : S extends readonly unknown[]
    ? { [I in keyof S]: CheckName<S[I], Allowed> }
    : { [K in keyof S]: K extends string ? (string extends K ? S[K] : K extends Allowed ? S[K] : never) : S[K] }

/** @internal with()/load()'s specs, checked: each name one of M's relation paths. The literals stay readable from S. */
export type EagerLoads<M, S extends readonly unknown[]> = S & { [I in keyof S]: CheckSpec<S[I], EagerLoadName<M>> }

/** @internal withCount()'s and the aggregates' specs, checked: each name one of M's relations, maybe aliased. */
export type Aggregates<M, S extends readonly unknown[]> = S & { [I in keyof S]: CheckSpec<S[I], AggregateName<M>> }

/** @internal withSum() and its kin: one spec or a list of them, checked. */
export type AggregateSpecs<M, S> = S & (S extends readonly unknown[] ? { [I in keyof S]: CheckSpec<S[I], AggregateName<M>> } : CheckSpec<S, AggregateName<M>>)

/** @internal has(), whereHas() and their kin: a relation path of M. */
export type RelationPathArg<M, N extends string> = N & CheckName<N, RelationPath<M>>

/** 'id, name' → 'id' | 'name'. */
type Trim<S extends string> = S extends ` ${infer R}` ? Trim<R> : S extends `${infer R} ` ? Trim<R> : S
type SplitColumns<S extends string> = S extends `${infer Head},${infer Rest}` ? Trim<Head> | SplitColumns<Rest> : Trim<S>

/** A relation in a LoadedTree with nothing loaded below it (`{}`). */
export type LoadedLeaf = Record<never, never>

/** One eager-load name as a tree: 'comments.author' → { comments: { author: {} } }, 'tags:id,name' → { tags: { $columns: … } }. */
type PathTree<P extends string> = P extends `${infer Head}.${infer Rest}`
  ? { [K in Head]: PathTree<Rest> }
  : P extends `${infer Name}:${infer Columns}`
    ? { [K in Name]: { $columns: SplitColumns<Columns> } }
    : { [K in P]: LoadedLeaf }

/** The names in with()'s or load()'s specs: a name, a list's names, an object's keys. */
type SpecNames<S> = S extends string ? S : S extends readonly (infer E)[] ? Extract<E, string> : S extends object ? Extract<keyof S, string> : never

type UnionToIntersection<U> = (U extends unknown ? (x: U) => void : never) extends (x: infer I) => void ? I : never
type DeepSimplify<T> = T extends object ? { [K in keyof T]: DeepSimplify<T[K]> } : T

/**
 * What with() or load() loads, as a tree: with('user', 'comments.author', 'tags:id,name', { comments: … }) →
 * `{ user: {}; comments: { author: {} }; tags: { $columns: 'id' | 'name' } }`. A name typed `string` records nothing.
 */
export type LoadedTree<Specs extends readonly unknown[]> =
  string extends SpecNames<Specs[number]>
    ? LoadedLeaf
    : [SpecNames<Specs[number]>] extends [never]
      ? LoadedLeaf
      : DeepSimplify<UnionToIntersection<PathTree<SpecNames<Specs[number]>>>>

/** A model with what was loaded on it, in the phantom `$loaded` (page prop types read it). Nothing loaded: the model. */
export type WithLoaded<M, Tree> = keyof Tree extends never ? M : M & { readonly $loaded?: Tree }

/** @internal with()'s builder: the query's builder over the loaded model type (with its scopes), then the builder itself. */
export type LoadedBuilder<Self, M2 extends Model> = (Self extends { readonly $modelClass?: infer C }
  ? C extends typeof Model
    ? ModelBuilder<C, M2>
    : Builder<M2>
  : Builder<M2>) &
  Self
