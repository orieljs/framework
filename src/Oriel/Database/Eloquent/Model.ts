import { AsyncLocalStorage } from 'node:async_hooks'
import { DatabaseManager, Hasher, type ModelInstance, type Row } from '@orieljs/contracts'
import { Collection, type LazyCollection } from '@orieljs/collections'
import { currentContainer, inject } from '@orieljs/container'
import { serializeDate, Str } from '@orieljs/support'
import { Connection } from '../Connection'
import { DatabaseConfigError, LogicError, MassAssignmentError, RelationNotFoundError, RelationNotLoadedError } from '../errors'
import type { CursorPaginator, Cursor } from '../Pagination/CursorPaginator'
import type { LengthAwarePaginator } from '../Pagination/LengthAwarePaginator'
import type { Paginator } from '../Pagination/Paginator'
import type { DateWhereArgs, Direction, Truthy } from '../Query/Builder'
import type { Expression } from '../Query/Expression'
import { Builder, type EagerLoadSpec, type RelationConstraint } from './Builder'
import { castGet, castSet, isEquivalent, isHashedCast, isJsonCast, type CastDefinition } from './casts'
import { EloquentCollection } from './Collection'
import { Factory, type Many, type State } from './Factories/Factory'
import {
  eventDispatcher, MODEL_EVENTS, modelEventName, modelEventsMuted, requireEventDispatcher, withoutModelEvents,
  type ModelEvent, type ModelListener,
} from './events'
import { BelongsTo } from './Relations/BelongsTo'
import { BelongsToMany } from './Relations/BelongsToMany'
import { HasMany } from './Relations/HasMany'
import { HasManyThrough } from './Relations/HasManyThrough'
import { HasOne } from './Relations/HasOne'
import { MorphMany } from './Relations/MorphMany'
import { MorphOne } from './Relations/MorphOne'
import { MorphTo } from './Relations/MorphTo'
import { getMorphAlias, rememberModelClass, resolveMorphClass, setModelBaseClass } from './Relations/morphMap'
import { Relation } from './Relations/Relation'
import type { GlobalScope, Scope, ScopeCallback } from './Scope'
import { SoftDeletingScope } from './SoftDeletingScope'
import type { AggregateSpecs, Aggregates, Column, EagerLoads, LoadedTree, LooseSpec, ModelBuilder, WithLoaded, ModelKey, RelationNames, RelationPath, RelationPathArg, RelationValue, Scopes, SearchAttributes, WhereArgs, WriteAttributes } from './types'

type AnyFunction = (...args: unknown[]) => unknown

/**
 * The last of a model's own methods read through its proxy, and the model it was read on: `post.author()` reads
 * `author` just before the call, so belongsTo() can name its relation after the method that calls it. Property keys
 * survive bundling and minification, where function names and stack frames don't.
 */
const methodRead: { model: object | undefined; key: string | undefined; fn: unknown } = { model: undefined, key: undefined, fn: undefined }

/**
 * Whether a method's code builds the relation: it calls belongsTo(), or the parent's method of its own name
 * (`super.author()`, an override that narrows it). Only such a method names the relation it returns (once per function).
 */
const buildsRelation = new WeakMap<object, boolean>()
function isRelationMethod(fn: unknown, key: string): boolean {
  if (typeof fn !== 'function') return false
  let builds = buildsRelation.get(fn)
  if (builds === undefined) {
    const code = Function.prototype.toString.call(fn)
    builds = /\.belongsTo\s*[(<]/.test(code) || code.includes(`super.${key}(`)
    buildsRelation.set(fn, builds)
  }
  return builds
}

/**
 * Every model instance is a Proxy. Real members (fields, methods, getters, config such as `fillable`) are read and
 * written normally; any other property is an attribute: `post.title` → getAttribute('title') (accessors, casts),
 * `post.title = 'x'` → setAttribute('title', 'x') (mutators, casts).
 */
const handler: ProxyHandler<Model> = {
  get(target, key, receiver) {
    if (typeof key === 'symbol' || key in target) {
      const value: unknown = Reflect.get(target, key, receiver)
      if (typeof key === 'string' && typeof value === 'function' && !(key in Model.prototype)) {
        methodRead.model = receiver
        methodRead.key = key
        methodRead.fn = value
        if (relationGuard.enabled && !Object.hasOwn(target, key)) return guardedMethod(target.constructor as typeof Model, key, value as AnyFunction)
      }
      return value
    }
    return (receiver as Model).getAttribute(key)
  },
  set(target, key, value, receiver) {
    if (typeof key === 'symbol' || key in target) return Reflect.set(target, key, value, receiver)
    ;(receiver as Model).setAttribute(key, value)
    return true
  },
}

/**
 * The relation guard: `post.author` is the relation method, so `post.author.name` is the function's name ('author')
 * and `post.author.email` is undefined, with no error. While the guard is on (outside production), a model's own
 * methods are handed out wrapped, and reading `name`, `length` or a property a function doesn't have from one warns
 * once per class, method and property. Calling, binding and comparing the methods are untouched.
 */
const relationGuard = { enabled: true, warned: new Set<string>() }
const guardedMethods = new WeakMap<AnyFunction, Map<typeof Model, AnyFunction>>()

function guardedMethod(cls: typeof Model, key: string, method: AnyFunction): AnyFunction {
  let byClass = guardedMethods.get(method)
  if (!byClass) guardedMethods.set(method, (byClass = new Map()))
  let guarded = byClass.get(cls)
  if (!guarded) {
    guarded = new Proxy(method, {
      get(target, property, receiver) {
        if (typeof property === 'string' && (property === 'name' || property === 'length' || !(property in target))) {
          warnRelationPropertyAccess(cls.name, key, property)
        }
        // bind() reads name and length, and a proxied function's toString() prints [native code]: use the method itself.
        if (property === 'bind') return (thisArg: unknown, ...args: unknown[]) => Function.prototype.bind.call(target, thisArg, ...args)
        if (property === 'toString') return () => Function.prototype.toString.call(target)
        return Reflect.get(target, property, receiver)
      },
    })
    byClass.set(cls, guarded)
  }
  return guarded
}

function warnRelationPropertyAccess(model: string, method: string, property: string): void {
  const id = `${model}.${method}.${property}`
  if (relationGuard.warned.has(id)) return
  relationGuard.warned.add(id)
  console.warn(
    `[${model}] ${method} is a method, so ${method}.${property} reads the function, not an attribute of a related model. ` +
      `Read a loaded relation with getRelation('${method}') (after with('${method}') or load('${method}')), or query it with ` +
      `await ${method}().first().`,
  )
}

const bootedModels = new Set<typeof Model>()
const prototypes = new Map<typeof Model, Model>()
const unguardedGlobally = { value: false }
/** Model classes whose default withCount is being added (breaks recursion through their relations). */
const addingDefaultCounts = new Set<typeof Model>()
/** The only keys a guarded-list model accepts from fill(): a plain column name, no spaces, dots or quoting tricks. */
const PLAIN_COLUMN = /^[A-Za-z_][A-Za-z0-9_]*$/
const unguardedScope = new AsyncLocalStorage<boolean>()
const globalScopes = new Map<typeof Model, Map<string, GlobalScope>>()
let anonymousScopes = 0

type Instance<C extends typeof Model> = InstanceType<C>
type ScopeClass = abstract new (...args: never[]) => unknown

/** Post.published() for every static scopePublished() (installed when the class boots). */
function installScopeProxies(cls: typeof Model): void {
  for (let current: unknown = cls; current && current !== Model; current = Object.getPrototypeOf(current)) {
    for (const key of Object.getOwnPropertyNames(current)) {
      if (!key.startsWith('scope') || key.length <= 5) continue
      if (typeof Reflect.get(current as object, key) !== 'function') continue
      const name = Str.lcfirst(key.slice(5))
      if (name in cls) continue
      Object.defineProperty(cls, name, {
        configurable: true,
        writable: true,
        value(this: typeof Model, ...args: unknown[]) {
          const query = this.query() as unknown as Record<string, (...a: unknown[]) => unknown>
          return query[name]!(...args)
        },
      })
    }
  }
}

/** A method defined on the model's class (never an attribute), e.g. getFullNameAttribute. */
function methodOf(model: Model, name: string): AnyFunction | undefined {
  const value: unknown = Reflect.get(Object.getPrototypeOf(model) as object, name)
  return typeof value === 'function' ? (value as AnyFunction) : undefined
}

/** The application's Hasher, for the hashed cast. */
function hasher(): Hasher {
  const container = currentContainer()
  if (!container?.bound(Hasher)) throw new LogicError('The hashed cast needs a Hasher: register HashingServiceProvider (or bind the Hasher contract).')
  return container.make(Hasher)
}

/** The models whose toArray() is running: a model met again inside it (a chaperone() cycle) gives its attributes only. */
const serializing = new WeakSet<Model>()

export { serializeDate }

/**
 * Eloquent's Model: an Active Record over one table.
 *
 * Config lives in instance fields, as in Laravel: `protected fillable = ['title']`, `protected casts = {…}`,
 * `protected hidden = ['password']`, `protected table = 'posts'`. Attribute columns are never declared as class
 * fields (they would shadow the Proxy); their types come from `oriel model:types`, or from `declare title: string`.
 * `new Post()` takes no arguments: use Post.make(attrs), Post.create(attrs) or new Post().fill(attrs).
 */
export class Model implements ModelInstance {
  static CREATED_AT: string | null = 'created_at'
  static UPDATED_AT: string | null = 'updated_at'
  static DELETED_AT = 'deleted_at'

  // ---------------------------------------------------------------- config (override in subclasses)

  /** The table (default: the snake_case plural of the class name: BlogPost → blog_posts). */
  protected table: string | undefined = undefined
  protected primaryKey = 'id'
  protected keyType: 'int' | 'string' = 'int'
  incrementing = true
  /** Attributes that fill()/create() may set. */
  protected fillable: string[] = []
  /** Attributes fill() never sets. ['*'] (the default) guards everything that isn't fillable. */
  protected guarded: string[] = ['*']
  protected casts: Readonly<Record<string, CastDefinition>> = {}
  /** Left out of toArray()/toJSON(). */
  protected hidden: string[] = []
  /** When non-empty, only these are in toArray()/toJSON(). */
  protected visible: string[] = []
  /** Accessor-only attributes added to toArray()/toJSON(). */
  protected appends: string[] = []
  timestamps = true
  /** Turns on soft deletes (Laravel's `use SoftDeletes`): deleted_at instead of a real delete. */
  protected softDeletes = false
  /** The connection name (default: config('database.default')). */
  protected connection: string | undefined = undefined
  protected perPage = 15
  /** Relations every query of this model eager loads (Laravel's $with). */
  protected with: string[] = []
  /** Relation counts every query of this model adds (Laravel's $withCount). */
  protected withCount: string[] = []

  // ---------------------------------------------------------------- state

  exists = false
  wasRecentlyCreated = false
  protected forceDeleting = false
  protected attributes: Row = {}
  protected original: Row = {}
  protected changes: Row = {}
  protected relations: Record<string, unknown> = {}
  /** Decoded json/array/object/collection values, so in-place changes are seen by save(). */
  protected castCache = new Map<string, { raw: unknown; value: unknown }>()
  /** Attributes with the hashed cast that were assigned a value since the last save; save() hashes them. */
  protected pendingHashes = new Set<string>()

  constructor() {
    ;(this.constructor as typeof Model).bootIfNotBooted()
    return new Proxy(this, handler)
  }

  // ---------------------------------------------------------------- booting

  /** Runs booting()/booted() once per class, the first time the class is instantiated. */
  static bootIfNotBooted(): void {
    if (bootedModels.has(this)) return
    bootedModels.add(this)
    rememberModelClass(this)
    this.booting()
    this.boot()
    this.booted()
  }

  /**
   * Framework hook: installs the static scope proxies (Post.published()) and, with `softDeletes = true`, the soft
   * delete scope. Overrides must call super.boot().
   */
  static boot(): void {
    installScopeProxies(this)
    if (this.prototypeInstance().usesSoftDeletes()) this.addGlobalScope(new SoftDeletingScope())
  }

  /** Runs before boot(). */
  static booting(): void {}

  /** Register global scopes and model event listeners here: static booted() { this.addGlobalScope(…) }. */
  static booted(): void {}

  /**
   * Forgets which classes are booted, and their global scopes (Laravel's clearBootedModels()), so the next use boots
   * them again: booted() re-registers its scopes and event listeners against the current application. Every new
   * application does this (DatabaseServiceProvider.register()).
   */
  static clearBootedModels(): void {
    bootedModels.clear()
    prototypes.clear()
    globalScopes.clear()
  }

  /** One cached instance per class, used by static methods to read config (table, key, casts, …). */
  static prototypeInstance<M extends Model>(this: new () => M): M {
    const cls = this as unknown as typeof Model
    let instance = prototypes.get(cls)
    if (!instance) {
      instance = new cls()
      prototypes.set(cls, instance)
    }
    return instance as M
  }

  /** A new, unsaved model filled with attributes (mass assignment rules apply). */
  static make<M extends Model, const T extends object = Row>(this: new () => M, attributes?: T & WriteAttributes<M, T>): M {
    return new this().fill((attributes ?? {}) as Row)
  }

  // ---------------------------------------------------------------- global scopes

  /**
   * Adds a global scope to every query of this class: addGlobalScope('published', q => …),
   * addGlobalScope(new ActiveScope()) (named after its class) or addGlobalScope(q => …).
   */
  static addGlobalScope(scope: Scope | ScopeCallback): string
  static addGlobalScope(name: string, scope: GlobalScope): string
  static addGlobalScope(nameOrScope: string | GlobalScope, implementation?: GlobalScope): string {
    let name: string
    let scope: GlobalScope
    if (typeof nameOrScope === 'string') {
      name = nameOrScope
      scope = implementation!
    } else {
      scope = nameOrScope
      name = typeof scope === 'function' ? `closure#${++anonymousScopes}` : scope.constructor.name
    }
    let scopes = globalScopes.get(this)
    if (!scopes) globalScopes.set(this, (scopes = new Map()))
    scopes.set(name, scope)
    return name
  }

  static hasGlobalScope(scope: string | ScopeClass): boolean {
    return globalScopes.get(this)?.has(typeof scope === 'string' ? scope : scope.name) ?? false
  }

  static getGlobalScopes(): Map<string, GlobalScope> {
    return new Map(globalScopes.get(this))
  }

  // ---------------------------------------------------------------- model events and observers

  /** Registers a listener for one of this model's events ('eloquent.<event>: <Class>'). Needs an EventDispatcher. */
  static registerModelEvent<C extends typeof Model>(this: C, event: ModelEvent, callback: ModelListener<InstanceType<C>>): void {
    requireEventDispatcher(this.name).listen(modelEventName(event, this.name), (model: unknown) => callback(model as InstanceType<C>))
  }

  static retrieved<C extends typeof Model>(this: C, callback: ModelListener<InstanceType<C>>): void {
    this.registerModelEvent('retrieved', callback)
  }

  static creating<C extends typeof Model>(this: C, callback: ModelListener<InstanceType<C>>): void {
    this.registerModelEvent('creating', callback)
  }

  static created<C extends typeof Model>(this: C, callback: ModelListener<InstanceType<C>>): void {
    this.registerModelEvent('created', callback)
  }

  static updating<C extends typeof Model>(this: C, callback: ModelListener<InstanceType<C>>): void {
    this.registerModelEvent('updating', callback)
  }

  static updated<C extends typeof Model>(this: C, callback: ModelListener<InstanceType<C>>): void {
    this.registerModelEvent('updated', callback)
  }

  static saving<C extends typeof Model>(this: C, callback: ModelListener<InstanceType<C>>): void {
    this.registerModelEvent('saving', callback)
  }

  static saved<C extends typeof Model>(this: C, callback: ModelListener<InstanceType<C>>): void {
    this.registerModelEvent('saved', callback)
  }

  static deleting<C extends typeof Model>(this: C, callback: ModelListener<InstanceType<C>>): void {
    this.registerModelEvent('deleting', callback)
  }

  static deleted<C extends typeof Model>(this: C, callback: ModelListener<InstanceType<C>>): void {
    this.registerModelEvent('deleted', callback)
  }

  static restoring<C extends typeof Model>(this: C, callback: ModelListener<InstanceType<C>>): void {
    this.registerModelEvent('restoring', callback)
  }

  static restored<C extends typeof Model>(this: C, callback: ModelListener<InstanceType<C>>): void {
    this.registerModelEvent('restored', callback)
  }

  static forceDeleting<C extends typeof Model>(this: C, callback: ModelListener<InstanceType<C>>): void {
    this.registerModelEvent('forceDeleting', callback)
  }

  static forceDeleted<C extends typeof Model>(this: C, callback: ModelListener<InstanceType<C>>): void {
    this.registerModelEvent('forceDeleted', callback)
  }

  /**
   * Registers observers: every method named after a model event (created, updating, …) becomes a listener.
   * Observer classes are resolved from the container.
   */
  static observe(...observers: Array<object | (new () => object)>): void {
    const dispatcher = requireEventDispatcher(this.name)
    for (const entry of observers) {
      const observer = (typeof entry === 'function' ? (currentContainer()?.make(entry as new () => object) ?? new (entry as new () => object)()) : entry) as Record<string, unknown>
      for (const event of MODEL_EVENTS) {
        const method = observer[event]
        if (typeof method !== 'function') continue
        dispatcher.listen(modelEventName(event, this.name), (model: unknown) => (method as (m: unknown) => unknown).call(observer, model))
      }
    }
  }

  /**
   * Turns the relation guard on or off: while it is on, reading a property of a relation method as if it were the
   * related model (`post.author.name`) warns once with how to read the relation. DatabaseServiceProvider turns it on
   * outside production. Turning it on again forgets which warnings were given.
   */
  static warnOnRelationPropertyAccess(enabled = true): void {
    relationGuard.enabled = enabled
    if (enabled) relationGuard.warned.clear()
  }

  static warnsOnRelationPropertyAccess(): boolean {
    return relationGuard.enabled
  }

  /** Runs fn with model events off, for this async context only. */
  static withoutEvents<R>(fn: () => R): R {
    return withoutModelEvents(fn)
  }

  // ---------------------------------------------------------------- static query API (Post.where(…), Post.find(…))

  /** A new query of this model, with its global scopes. */
  static query<C extends typeof Model>(this: C): ModelBuilder<C> {
    return (this as typeof Model).prototypeInstance().newQuery() as unknown as ModelBuilder<C>
  }

  static where<C extends typeof Model>(this: C, ...args: WhereArgs<Instance<C>, ModelBuilder<C>>): ModelBuilder<C> {
    const query = this.query()
    return Reflect.apply(query.where, query, args) as ModelBuilder<C>
  }

  /** Post.when(request.query('q'), (query, q) => query.whereLike('title', `%${q}%`)): a new query, then when(). */
  static when<C extends typeof Model, V>(this: C, value: (query: ModelBuilder<C>) => V, callback: (query: ModelBuilder<C>, value: Truthy<V>) => unknown, otherwise?: (query: ModelBuilder<C>, value: V) => unknown): ModelBuilder<C>
  static when<C extends typeof Model, V>(this: C, value: V, callback: (query: ModelBuilder<C>, value: Truthy<V>) => unknown, otherwise?: (query: ModelBuilder<C>, value: V) => unknown): ModelBuilder<C>
  static when<C extends typeof Model>(this: C, ...args: unknown[]): ModelBuilder<C> {
    const query = this.query()
    return Reflect.apply(query.when, query, args) as ModelBuilder<C>
  }

  /** A new query, then unless(): the callback runs when the value is falsy. */
  static unless<C extends typeof Model, V>(this: C, value: (query: ModelBuilder<C>) => V, callback: (query: ModelBuilder<C>, value: V) => unknown, otherwise?: (query: ModelBuilder<C>, value: Truthy<V>) => unknown): ModelBuilder<C>
  static unless<C extends typeof Model, V>(this: C, value: V, callback: (query: ModelBuilder<C>, value: V) => unknown, otherwise?: (query: ModelBuilder<C>, value: Truthy<V>) => unknown): ModelBuilder<C>
  static unless<C extends typeof Model>(this: C, ...args: unknown[]): ModelBuilder<C> {
    const query = this.query()
    return Reflect.apply(query.unless, query, args) as ModelBuilder<C>
  }

  static whereKey<C extends typeof Model>(this: C, id: unknown): ModelBuilder<C> {
    return this.query().whereKey(id)
  }

  static whereIn<C extends typeof Model>(this: C, column: Column<Instance<C>> | Expression, values: readonly unknown[]): ModelBuilder<C> {
    return this.query().whereIn(column, values)
  }

  static whereNotIn<C extends typeof Model>(this: C, column: Column<Instance<C>> | Expression, values: readonly unknown[]): ModelBuilder<C> {
    return this.query().whereNotIn(column, values)
  }

  static whereNull<C extends typeof Model>(this: C, column: Column<Instance<C>> | Expression): ModelBuilder<C> {
    return this.query().whereNull(column)
  }

  static whereNotNull<C extends typeof Model>(this: C, column: Column<Instance<C>> | Expression): ModelBuilder<C> {
    return this.query().whereNotNull(column)
  }

  static whereBetween<C extends typeof Model>(this: C, column: Column<Instance<C>> | Expression, values: readonly [unknown, unknown]): ModelBuilder<C> {
    return this.query().whereBetween(column, values)
  }

  /** Post.whereLike('title', `%${term}%`): case-insensitive unless caseSensitive (see the query builder's whereLike()). */
  static whereLike<C extends typeof Model>(this: C, column: Column<Instance<C>> | Expression, value: string, caseSensitive = false): ModelBuilder<C> {
    return this.query().whereLike(column, value, caseSensitive)
  }

  static whereNotLike<C extends typeof Model>(this: C, column: Column<Instance<C>> | Expression, value: string, caseSensitive = false): ModelBuilder<C> {
    return this.query().whereNotLike(column, value, caseSensitive)
  }

  /** Post.whereDate('published_at', '2026-01-05'), Post.whereDate('published_at', '<', new Date()). */
  static whereDate<C extends typeof Model>(this: C, column: Column<Instance<C>> | Expression, ...args: DateWhereArgs): ModelBuilder<C> {
    return this.query().whereDate(column, ...args)
  }

  static whereTime<C extends typeof Model>(this: C, column: Column<Instance<C>> | Expression, ...args: DateWhereArgs): ModelBuilder<C> {
    return this.query().whereTime(column, ...args)
  }

  static whereDay<C extends typeof Model>(this: C, column: Column<Instance<C>> | Expression, ...args: DateWhereArgs): ModelBuilder<C> {
    return this.query().whereDay(column, ...args)
  }

  static whereMonth<C extends typeof Model>(this: C, column: Column<Instance<C>> | Expression, ...args: DateWhereArgs): ModelBuilder<C> {
    return this.query().whereMonth(column, ...args)
  }

  static whereYear<C extends typeof Model>(this: C, column: Column<Instance<C>> | Expression, ...args: DateWhereArgs): ModelBuilder<C> {
    return this.query().whereYear(column, ...args)
  }

  static whereColumn<C extends typeof Model>(this: C, first: Column<Instance<C>>, operatorOrSecond: string, second?: Column<Instance<C>>): ModelBuilder<C> {
    return this.query().whereColumn(first, operatorOrSecond, second)
  }

  static whereRaw<C extends typeof Model>(this: C, sql: string, bindings: readonly unknown[] = []): ModelBuilder<C> {
    return this.query().whereRaw(sql, bindings)
  }

  static select<C extends typeof Model>(this: C, ...columns: Array<Column<Instance<C>> | Expression>): ModelBuilder<C> {
    return this.query().select(...columns)
  }

  static orderBy<C extends typeof Model>(this: C, column: Column<Instance<C>> | Expression, direction: Direction = 'asc'): ModelBuilder<C> {
    return this.query().orderBy(column, direction)
  }

  static latest<C extends typeof Model>(this: C, column?: Column<Instance<C>>): ModelBuilder<C> {
    return this.query().latest(column)
  }

  static oldest<C extends typeof Model>(this: C, column?: Column<Instance<C>>): ModelBuilder<C> {
    return this.query().oldest(column)
  }

  static inRandomOrder<C extends typeof Model>(this: C): ModelBuilder<C> {
    return this.query().inRandomOrder()
  }

  static limit<C extends typeof Model>(this: C, count: number): ModelBuilder<C> {
    return this.query().limit(count)
  }

  static take<C extends typeof Model>(this: C, count: number): ModelBuilder<C> {
    return this.query().take(count)
  }

  static withoutGlobalScope<C extends typeof Model>(this: C, scope: string | ScopeClass): ModelBuilder<C> {
    return this.query().withoutGlobalScope(scope)
  }

  static withoutGlobalScopes<C extends typeof Model>(this: C, scopes?: Array<string | ScopeClass>): ModelBuilder<C> {
    return this.query().withoutGlobalScopes(scopes)
  }

  /** Eager loads relations: Post.with('author', 'comments.user').get(). */
  static with<C extends typeof Model, const S extends readonly LooseSpec[]>(
    this: C,
    ...relations: EagerLoads<Instance<C>, S>
  ): ModelBuilder<C, WithLoaded<Instance<C>, LoadedTree<S>>> & ModelBuilder<C> {
    return this.query().with(...(relations as readonly LooseSpec[] as never[])) as never
  }

  static withCount<C extends typeof Model, const S extends readonly LooseSpec[]>(this: C, ...relations: Aggregates<Instance<C>, S>): ModelBuilder<C> {
    return this.query().withCount(...relations)
  }

  /** Post.withSum('orders', 'price'): adds orders_sum_price. */
  static withSum<C extends typeof Model, const S extends LooseSpec | readonly LooseSpec[]>(this: C, relations: AggregateSpecs<Instance<C>, S>, column: string | Expression): ModelBuilder<C> {
    return this.query().withSum(relations, column)
  }

  static withAvg<C extends typeof Model, const S extends LooseSpec | readonly LooseSpec[]>(this: C, relations: AggregateSpecs<Instance<C>, S>, column: string | Expression): ModelBuilder<C> {
    return this.query().withAvg(relations, column)
  }

  static withMin<C extends typeof Model, const S extends LooseSpec | readonly LooseSpec[]>(this: C, relations: AggregateSpecs<Instance<C>, S>, column: string | Expression): ModelBuilder<C> {
    return this.query().withMin(relations, column)
  }

  static withMax<C extends typeof Model, const S extends LooseSpec | readonly LooseSpec[]>(this: C, relations: AggregateSpecs<Instance<C>, S>, column: string | Expression): ModelBuilder<C> {
    return this.query().withMax(relations, column)
  }

  static withExists<C extends typeof Model, const S extends readonly LooseSpec[]>(this: C, ...relations: Aggregates<Instance<C>, S>): ModelBuilder<C> {
    return this.query().withExists(...relations)
  }

  static withAggregate<C extends typeof Model, const S extends LooseSpec | readonly LooseSpec[]>(this: C, relations: AggregateSpecs<Instance<C>, S>, column: string | Expression, fn?: string): ModelBuilder<C> {
    return this.query().withAggregate(relations, column, fn)
  }

  static has<C extends typeof Model, const N extends RelationPath<Instance<C>> | (string & {})>(this: C, relation: RelationPathArg<Instance<C>, N>, operator = '>=', count = 1): ModelBuilder<C> {
    return this.query().has(relation, operator, count)
  }

  static whereHas<C extends typeof Model, const N extends RelationPath<Instance<C>> | (string & {})>(this: C, relation: RelationPathArg<Instance<C>, N>, callback?: RelationConstraint, operator = '>=', count = 1): ModelBuilder<C> {
    return this.query().whereHas(relation, callback, operator, count)
  }

  static doesntHave<C extends typeof Model, const N extends RelationPath<Instance<C>> | (string & {})>(this: C, relation: RelationPathArg<Instance<C>, N>): ModelBuilder<C> {
    return this.query().doesntHave(relation)
  }

  static whereDoesntHave<C extends typeof Model, const N extends RelationPath<Instance<C>> | (string & {})>(this: C, relation: RelationPathArg<Instance<C>, N>, callback?: RelationConstraint): ModelBuilder<C> {
    return this.query().whereDoesntHave(relation, callback)
  }

  /** Soft deletes: include trashed rows. */
  static withTrashed<C extends typeof Model>(this: C): ModelBuilder<C> {
    return this.query().withTrashed()
  }

  /** Soft deletes: only trashed rows. */
  static onlyTrashed<C extends typeof Model>(this: C): ModelBuilder<C> {
    return this.query().onlyTrashed()
  }

  static withoutTrashed<C extends typeof Model>(this: C): ModelBuilder<C> {
    return this.query().withoutTrashed()
  }

  static all<C extends typeof Model>(this: C): Promise<EloquentCollection<Instance<C>>> {
    return this.query().get()
  }

  static find<C extends typeof Model>(this: C, ids: readonly unknown[]): Promise<EloquentCollection<Instance<C>>>
  static find<C extends typeof Model>(this: C, id: ModelKey | null | undefined): Promise<Instance<C> | undefined>
  /** A key typed `unknown` may be an array at run time (`?id[]=1`): a model or a collection. */
  static find<C extends typeof Model>(this: C, id: unknown): Promise<Instance<C> | EloquentCollection<Instance<C>> | undefined>
  static find<C extends typeof Model>(this: C, id: unknown): Promise<Instance<C> | undefined | EloquentCollection<Instance<C>>> {
    return this.query().find(id)
  }

  static findOrFail<C extends typeof Model>(this: C, ids: readonly unknown[]): Promise<EloquentCollection<Instance<C>>>
  static findOrFail<C extends typeof Model>(this: C, id: ModelKey | null | undefined): Promise<Instance<C>>
  static findOrFail<C extends typeof Model>(this: C, id: unknown): Promise<Instance<C> | EloquentCollection<Instance<C>>>
  static findOrFail<C extends typeof Model>(this: C, id: unknown): Promise<Instance<C> | EloquentCollection<Instance<C>>> {
    return this.query().findOrFail(id)
  }

  static findMany<C extends typeof Model>(this: C, ids: readonly unknown[]): Promise<EloquentCollection<Instance<C>>> {
    return this.query().findMany(ids)
  }

  static first<C extends typeof Model>(this: C): Promise<Instance<C> | undefined> {
    return this.query().first()
  }

  static firstOrFail<C extends typeof Model>(this: C): Promise<Instance<C>> {
    return this.query().firstOrFail()
  }

  static firstWhere<C extends typeof Model>(this: C, column: Column<Instance<C>> | Expression, operatorOrValue: unknown, value?: unknown): Promise<Instance<C> | undefined> {
    return this.query().firstWhere(column, operatorOrValue, value)
  }

  static count(): Promise<number> {
    return this.query().count()
  }

  static exists(): Promise<boolean> {
    return this.query().exists()
  }

  static pluck<C extends typeof Model, V = unknown>(this: C, column: Column<Instance<C>>): Promise<Collection<V>> {
    return this.query().pluck<V>(column)
  }

  static paginate<C extends typeof Model>(this: C, perPage?: number, columns?: string[], pageName?: string, page?: number): Promise<LengthAwarePaginator<Instance<C>>> {
    return this.query().paginate(perPage, columns, pageName, page)
  }

  static simplePaginate<C extends typeof Model>(this: C, perPage?: number, columns?: string[], pageName?: string, page?: number): Promise<Paginator<Instance<C>>> {
    return this.query().simplePaginate(perPage, columns, pageName, page)
  }

  static cursorPaginate<C extends typeof Model>(this: C, perPage?: number, columns?: string[], cursorName?: string, cursor?: Cursor | string): Promise<CursorPaginator<Instance<C>>> {
    return this.query().cursorPaginate(perPage, columns, cursorName, cursor)
  }

  static chunk<C extends typeof Model>(this: C, count: number, callback: (models: EloquentCollection<Instance<C>>, page: number) => unknown): Promise<boolean> {
    return this.query().chunk(count, callback)
  }

  static chunkById<C extends typeof Model>(this: C, count: number, callback: (models: EloquentCollection<Instance<C>>, page: number) => unknown): Promise<boolean> {
    return this.query().chunkById(count, callback)
  }

  static each<C extends typeof Model>(this: C, callback: (model: Instance<C>, index: number) => unknown, count?: number): Promise<boolean> {
    return this.query().each(callback, count)
  }

  static lazy<C extends typeof Model>(this: C, chunkSize?: number): LazyCollection<Instance<C>> {
    return this.query().lazy(chunkSize)
  }

  static lazyById<C extends typeof Model>(this: C, chunkSize?: number): LazyCollection<Instance<C>> {
    return this.query().lazyById(chunkSize)
  }

  /** Creates and saves a model (mass assignment rules apply). */
  static create<C extends typeof Model, const T extends object = Row>(this: C, attributes?: T & WriteAttributes<Instance<C>, T>): Promise<Instance<C>> {
    return this.query().create((attributes ?? {}) as Row)
  }

  static forceCreate<C extends typeof Model, const T extends object = Row>(this: C, attributes: T & WriteAttributes<Instance<C>, T>): Promise<Instance<C>> {
    return this.query().forceCreate(attributes as Row)
  }

  static firstOrNew<C extends typeof Model, const A extends object = Row, const V extends object = Row>(
    this: C,
    attributes: A & SearchAttributes<Instance<C>, A>,
    values?: V & WriteAttributes<Instance<C>, V>,
  ): Promise<Instance<C>> {
    return this.query().firstOrNew(attributes as Row, (values ?? {}) as Row)
  }

  static firstOrCreate<C extends typeof Model, const A extends object = Row, const V extends object = Row>(
    this: C,
    attributes: A & SearchAttributes<Instance<C>, A>,
    values?: V & WriteAttributes<Instance<C>, V>,
  ): Promise<Instance<C>> {
    return this.query().firstOrCreate(attributes as Row, (values ?? {}) as Row)
  }

  static updateOrCreate<C extends typeof Model, const A extends object = Row, const V extends object = Row>(
    this: C,
    attributes: A & SearchAttributes<Instance<C>, A>,
    values?: V & WriteAttributes<Instance<C>, V>,
  ): Promise<Instance<C>> {
    return this.query().updateOrCreate(attributes as Row, (values ?? {}) as Row)
  }

  /**
   * The model's registered factory (database/factories/<Model>Factory.ts): await User.factory().create(),
   * await User.factory(3).create(). Use UserFactory.new() to reach the factory's own state methods with their types.
   */
  static factory<C extends typeof Model>(this: C): Factory<InstanceType<C>>
  static factory<C extends typeof Model>(this: C, count: number, state?: State): Factory<InstanceType<C>> & Many
  static factory<C extends typeof Model>(this: C, count?: number, state?: State): Factory<InstanceType<C>> {
    let factory = Factory.forModel(this as unknown as new () => InstanceType<C>)
    if (count !== undefined) factory = factory.count(count)
    if (state) factory = factory.state(state)
    return factory
  }

  /** Deletes models by key, one by one, so model events fire. Returns how many were deleted. */
  static async destroy(...ids: Array<unknown | unknown[]>): Promise<number> {
    const keys = ids.flat()
    if (!keys.length) return 0
    let count = 0
    for (const model of await this.query().whereKey(keys).get()) if (await model.delete()) count++
    return count
  }

  // ---------------------------------------------------------------- mass assignment

  /** Disables mass assignment protection everywhere until reguard(). */
  static unguard(state = true): void {
    unguardedGlobally.value = state
  }

  static reguard(): void {
    unguardedGlobally.value = false
  }

  static isUnguarded(): boolean {
    return unguardedGlobally.value || unguardedScope.getStore() === true
  }

  /** Runs fn with mass assignment protection off, for this async context only (seeders, factories). */
  static unguarded<R>(fn: () => R): R {
    return unguardedScope.run(true, fn)
  }

  /** Sets the fillable attributes; the others are dropped, or throw MassAssignmentError on a totally guarded model. */
  fill<Self extends Model, const T extends object = Row, Concrete extends Model = Model>(this: Self & { readonly $self?: Concrete }, attributes: T & WriteAttributes<Concrete, T>): this {
    const totallyGuarded = this.totallyGuarded()
    for (const [key, value] of Object.entries(attributes as Row)) {
      if (this.isFillable(key)) this.setAttribute(key, value)
      else if (totallyGuarded) throw new MassAssignmentError(this.constructor.name, key)
    }
    // `this` is the receiver, typed with its $self for the checks above; the method returns it as itself.
    return this as never
  }

  /** Sets attributes with no mass assignment check. Never pass it request input. */
  forceFill<Self extends Model, const T extends object = Row, Concrete extends Model = Model>(this: Self & { readonly $self?: Concrete }, attributes: T & WriteAttributes<Concrete, T>): this {
    for (const [key, value] of Object.entries(attributes as Row)) this.setAttribute(key, value)
    return this as never
  }

  isFillable(key: string): boolean {
    if (Model.isUnguarded()) return true
    if (this.fillable.includes(key)) return true
    if (this.fillable.length > 0 || this.isGuarded(key)) return false
    return PLAIN_COLUMN.test(key) && !key.startsWith('_')
  }

  /** Guarded names match case-insensitively: SQLite and MySQL column names are case-insensitive. */
  isGuarded(key: string): boolean {
    if (this.guarded.length === 0) return false
    const lower = key.toLowerCase()
    return this.guarded.some((guarded) => guarded === '*' || guarded.toLowerCase() === lower)
  }

  totallyGuarded(): boolean {
    return !Model.isUnguarded() && this.fillable.length === 0 && this.guarded.length === 1 && this.guarded[0] === '*'
  }

  getFillable(): string[] {
    return [...this.fillable]
  }

  getGuarded(): string[] {
    return [...this.guarded]
  }

  // ---------------------------------------------------------------- attributes

  /** An attribute through its accessor or cast; undefined when the model doesn't have it. */
  getAttribute<T = unknown>(key: string): T {
    if (!key) return undefined as T
    if (Object.hasOwn(this.attributes, key) || this.hasGetMutator(key) || this.hasCast(key)) return this.getAttributeValue(key) as T
    return undefined as T
  }

  /** The attribute's value after its accessor (get<Name>Attribute) or cast. */
  getAttributeValue(key: string): unknown {
    const value = this.attributes[key]
    const accessor = this.mutatorFor('get', key)
    if (accessor) return accessor.call(this, value)
    return this.castAttribute(key, value)
  }

  /** Sets an attribute through its mutator (set<Name>Attribute) or cast. */
  setAttribute(key: string, value: unknown): this {
    const mutator = this.mutatorFor('set', key)
    if (mutator) {
      mutator.call(this, value)
      return this
    }
    const cast = this.getCasts()[key]
    this.castCache.delete(key)
    this.attributes[key] = cast === undefined ? value : castSet(this, key, cast, value, this.attributes, this.constructor.name)
    if (isHashedCast(cast)) {
      if (value === null || value === undefined) this.pendingHashes.delete(key)
      else this.pendingHashes.add(key)
    }
    return this
  }

  hasGetMutator(key: string): boolean {
    return this.mutatorFor('get', key) !== undefined
  }

  hasSetMutator(key: string): boolean {
    return this.mutatorFor('set', key) !== undefined
  }

  /** Every cast, including the implied ones: the incrementing key (int) and the timestamp columns (datetime). */
  getCasts(): Record<string, CastDefinition> {
    const implied: Record<string, CastDefinition> = {}
    if (this.getIncrementing()) implied[this.getKeyName()] = this.getKeyType() === 'int' ? 'int' : 'string'
    if (this.usesTimestamps()) {
      const created = this.getCreatedAtColumn()
      const updated = this.getUpdatedAtColumn()
      if (created) implied[created] = 'datetime'
      if (updated) implied[updated] = 'datetime'
    }
    if (this.softDeletes) implied[this.getDeletedAtColumn()] = 'datetime'
    return { ...implied, ...this.casts }
  }

  /** Adds casts to this instance only (Laravel's mergeCasts()); withCasts() on a query does it for each result. */
  mergeCasts(casts: Readonly<Record<string, CastDefinition>>): this {
    this.casts = { ...this.casts, ...casts }
    return this
  }

  hasCast(key: string, types?: string[]): boolean {
    const cast = this.getCasts()[key]
    if (cast === undefined) return false
    return types === undefined || (typeof cast === 'string' && types.includes(cast))
  }

  /** The stored attributes, with in-place changes to json casts written back. */
  getAttributes(): Row {
    this.mergeCachedCasts()
    return { ...this.attributes }
  }

  /** Replaces the stored attributes as-is (no casts or mutators); sync = also make them the original. */
  setRawAttributes(attributes: Row, sync = false): this {
    this.attributes = { ...attributes }
    this.castCache.clear()
    this.pendingHashes.clear()
    if (sync) this.syncOriginal()
    return this
  }

  /** The original value (cast), or every original value. */
  getOriginal(): Row
  getOriginal<T = unknown>(key: string): T
  getOriginal(key?: string): unknown {
    if (key !== undefined) return this.castAttribute(key, this.original[key], false)
    return Object.fromEntries(Object.keys(this.original).map((name) => [name, this.castAttribute(name, this.original[name], false)]))
  }

  getRawOriginal(): Row
  getRawOriginal<T = unknown>(key: string): T
  getRawOriginal(key?: string): unknown {
    return key === undefined ? { ...this.original } : this.original[key]
  }

  syncOriginal(): this {
    this.original = this.getAttributes()
    return this
  }

  syncOriginalAttributes(...keys: string[]): this {
    const current = this.getAttributes()
    for (const key of keys) this.original[key] = current[key]
    return this
  }

  /** The attributes that changed since the model was loaded or saved, compared by meaning (casts), not representation. */
  getDirty(): Row {
    this.mergeCachedCasts()
    const casts = this.getCasts()
    const dirty: Row = {}
    for (const [key, value] of Object.entries(this.attributes)) {
      const unchanged = Object.hasOwn(this.original, key) &&
        isEquivalent(casts[key], value, this.original[key], this, key, this.constructor.name)
      if (!unchanged) dirty[key] = value
    }
    return dirty
  }

  isDirty(...keys: Array<string | string[]>): boolean {
    const dirty = this.getDirty()
    const names = keys.flat()
    return names.length ? names.some((key) => Object.hasOwn(dirty, key)) : Object.keys(dirty).length > 0
  }

  isClean(...keys: Array<string | string[]>): boolean {
    return !this.isDirty(...keys)
  }

  /** The attributes the last save() changed. */
  getChanges(): Row {
    return { ...this.changes }
  }

  wasChanged(...keys: Array<string | string[]>): boolean {
    const names = keys.flat()
    return names.length ? names.some((key) => Object.hasOwn(this.changes, key)) : Object.keys(this.changes).length > 0
  }

  syncChanges(): this {
    this.changes = this.getDirty()
    return this
  }

  /** The given attributes (through accessors and casts). */
  only(...keys: Array<string | string[]>): Row {
    return Object.fromEntries(keys.flat().map((key) => [key, this.getAttribute(key)]))
  }

  /**
   * useCache = false skips the json-cast decode cache entirely (both reading and writing it): used by getOriginal(),
   * so a decoded original never aliases the live attribute's cached (and possibly in-place-mutated) object, even
   * when their raw stored strings are equal right after load/save.
   */
  protected castAttribute(key: string, value: unknown, useCache = true): unknown {
    const cast = this.getCasts()[key]
    if (cast === undefined) return value
    if (useCache && isJsonCast(cast) && value !== null && value !== undefined) {
      const cached = this.castCache.get(key)
      if (cached && cached.raw === value) return cached.value
      const decoded = castGet(this, key, cast, value, this.attributes, this.constructor.name)
      if (value === this.attributes[key]) this.castCache.set(key, { raw: value, value: decoded })
      return decoded
    }
    return castGet(this, key, cast, value, this.attributes, this.constructor.name)
  }

  /** Writes json casts that were changed in place (post.meta.views++) back into the stored attributes. */
  protected mergeCachedCasts(): void {
    const casts = this.getCasts()
    for (const [key, entry] of this.castCache) {
      if (this.attributes[key] !== entry.raw) {
        this.castCache.delete(key)
        continue
      }
      const encoded = castSet(this, key, casts[key]!, entry.value, this.attributes, this.constructor.name)
      if (encoded !== entry.raw) {
        this.attributes[key] = encoded
        entry.raw = encoded
      }
    }
  }

  private mutatorFor(kind: 'get' | 'set', key: string): AnyFunction | undefined {
    return methodOf(this, `${kind}${Str.studly(key)}Attribute`)
  }

  // ---------------------------------------------------------------- keys, table and naming

  getKeyName(): string {
    return this.primaryKey
  }

  getKeyType(): 'int' | 'string' {
    return this.keyType
  }

  getIncrementing(): boolean {
    return this.incrementing
  }

  /** Whether new rows get unique string ids before `creating` (HasUuids, HasUlids). */
  usesUniqueIds(): boolean {
    return false
  }

  /** The columns that get a unique id (HasUuids and HasUlids: the primary key). */
  uniqueIds(): string[] {
    return []
  }

  /** A new unique id (HasUuids: a version 7 UUID; HasUlids: a lower-case ULID). */
  newUniqueId(): string | undefined {
    return undefined
  }

  /** Whether a value has the shape of this model's unique ids (HasUuids: a UUID). Any value passes by default. */
  isValidUniqueId(_value: unknown): boolean {
    return true
  }

  /** Fills each empty unique id column with newUniqueId() (Laravel's setUniqueIds()). */
  setUniqueIds(): void {
    for (const column of this.uniqueIds()) {
      const value = this.getAttribute(column)
      if (value === undefined || value === null || value === '') this.setAttribute(column, this.newUniqueId())
    }
  }

  /** The primary key's value: a string, a number or a bigint, or nothing on a model not yet saved. */
  getKey(): ModelKey | null | undefined {
    return this.getAttribute(this.getKeyName()) as ModelKey | null | undefined
  }

  getTable(): string {
    return this.table ?? Str.snake(Str.plural(this.constructor.name))
  }

  getConnectionName(): string | undefined {
    return this.connection
  }

  getPerPage(): number {
    return this.perPage
  }

  /** 'posts.title' for 'title'. Already-qualified columns are returned as-is. */
  qualifyColumn(column: string): string {
    return column.includes('.') ? column : `${this.getTable()}.${column}`
  }

  getQualifiedKeyName(): string {
    return this.qualifyColumn(this.getKeyName())
  }

  /** The conventional foreign key pointing at this model: user_id for User. */
  getForeignKey(): string {
    return `${Str.snake(this.constructor.name)}_${this.getKeyName()}`
  }

  getRouteKeyName(): string {
    return this.getKeyName()
  }

  getRouteKey(): unknown {
    return this.getAttribute(this.getRouteKeyName())
  }

  /**
   * The model a route parameter value points at: where <field or route key> = value (global scopes apply, so a
   * soft-deleted row isn't found). A non-numeric value for an integer primary key, or a value that isn't a UUID
   * (ULID) for a unique id column, finds nothing without a query.
   */
  async resolveRouteBinding(value: string, field?: string): Promise<this | undefined> {
    const column = field ?? this.getRouteKeyName()
    if (column === this.getKeyName() && this.getKeyType() === 'int' && !/^-?\d+$/.test(value)) return undefined
    if (this.uniqueIds().includes(column) && !this.isValidUniqueId(value)) return undefined
    return this.resolveRouteBindingQuery(this.newQuery(), value, column).first()
  }

  /** Override to customize the binding query (Laravel's resolveRouteBindingQuery()). */
  resolveRouteBindingQuery(query: Builder<this>, value: string, field: string): Builder<this> {
    return query.where(this.qualifyColumn(field) as Column<this>, value)
  }

  usesTimestamps(): boolean {
    return this.timestamps
  }

  usesSoftDeletes(): boolean {
    return this.softDeletes
  }

  getCreatedAtColumn(): string | null {
    return (this.constructor as typeof Model).CREATED_AT
  }

  getUpdatedAtColumn(): string | null {
    return (this.constructor as typeof Model).UPDATED_AT
  }

  getDeletedAtColumn(): string {
    return (this.constructor as typeof Model).DELETED_AT
  }

  // ---------------------------------------------------------------- connection and queries

  /** The model's database connection, from the DatabaseManager binding. */
  getConnection(): Connection {
    const connection = inject(DatabaseManager).connection(this.getConnectionName())
    if (!(connection instanceof Connection)) {
      throw new DatabaseConfigError('Models need the DatabaseManager from @orieljs/database. Is DatabaseServiceProvider registered?')
    }
    return connection
  }

  setConnection(name: string | undefined): this {
    this.connection = name
    return this
  }

  setTable(table: string): this {
    this.table = table
    return this
  }

  /** A new instance of the same class, connection and table (mass assignment rules apply to attributes). */
  newInstance(attributes: Row = {}, exists = false): this {
    const model = new (this.constructor as new () => this)()
    model.exists = exists
    model.setConnection(this.getConnectionName())
    model.setTable(this.getTable())
    return model.fill(attributes)
  }

  /** An existing model from a database row (no casts or mutators applied to the row). */
  newFromBuilder(attributes: Row): this {
    const model = this.newInstance({}, true)
    model.setRawAttributes(attributes, true)
    return model
  }

  /** A query of this model with its global scopes and default eager loads. */
  newQuery(): Builder<this> {
    return this.registerGlobalScopes(this.newQueryWithoutScopes())
  }

  /** A query with the default eager loads (`with`, `withCount`) but no global scopes. */
  newQueryWithoutScopes(): Builder<this> {
    return this.registerDefaultEagerLoads(this.newModelQuery())
  }

  /** A query with the global scopes but no default eager loads. */
  newQueryWithoutRelationships(): Builder<this> {
    return this.registerGlobalScopes(this.newModelQuery())
  }

  /** Adds this class's global scopes to a builder (relations use it for the related model's scopes). */
  registerGlobalScopes<B extends Builder<Model>>(builder: B): B {
    for (const [name, scope] of globalScopes.get(this.constructor as typeof Model) ?? []) builder.withGlobalScope(name, scope)
    return builder
  }

  /**
   * Adds this class's default `with` and `withCount` to a builder (relations use it for the related model's
   * defaults). A default count that reaches the same class again while it is being added (a self-referencing
   * relation, or two models counting each other) is skipped there instead of recursing forever.
   */
  registerDefaultEagerLoads<B extends Builder<Model>>(builder: B): B {
    if (this.with.length) builder.with(...this.with)
    const cls = this.constructor as typeof Model
    if (!this.withCount.length || addingDefaultCounts.has(cls)) return builder
    addingDefaultCounts.add(cls)
    try {
      builder.withCount(...this.withCount)
    } finally {
      addingDefaultCounts.delete(cls)
    }
    return builder
  }

  /** A bare builder for this model: no global scopes, no default eager loads. */
  newModelQuery(): Builder<this> {
    return new Builder<this>(this)
  }

  // ---------------------------------------------------------------- persistence

  /**
   * Inserts the model, or updates its dirty attributes. Only changed columns are written; an unchanged model
   * runs no query at all. Returns false when a saving/creating/updating listener cancels.
   */
  async save(): Promise<boolean> {
    const query = this.newModelQuery()
    await this.hashPendingAttributes()
    if ((await this.fireModelEvent('saving')) === false) return false
    let saved: boolean
    if (this.exists) saved = this.isDirty() ? await this.performUpdate(query) : true
    else saved = await this.performInsert(query)
    if (saved) await this.finishSave()
    return saved
  }

  /**
   * Laravel's hashed cast (castAttributeAsHashedString()), run when the model is saved because the Hasher is
   * asynchronous: each newly assigned value is hashed before the saving event, so every listener sees the hash, and
   * again just before the write (after the creating or updating event), so a value a listener assigns is hashed too.
   * A value that is already a hash is kept when it uses the configured algorithm with options no stronger than the
   * configured ones (the hasher's verifyConfiguration(), as Laravel's), and refused otherwise. Only strings and numbers are hashed (null stays null); any other value is refused.
   */
  protected async hashPendingAttributes(): Promise<void> {
    if (!this.pendingHashes.size) return
    const hashing = hasher()
    for (const key of this.pendingHashes) {
      const value = this.attributes[key]
      if (value === null || value === undefined) continue
      if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'bigint') {
        throw new LogicError(`The hashed cast on [${key}] needs a string, got ${Array.isArray(value) ? 'array' : typeof value}.`)
      }
      const text = String(value)
      if (hashing.info(text).algorithm === 'unknown') this.attributes[key] = await hashing.make(text)
      else if (!(hashing.verifyConfiguration?.(text) ?? !hashing.needsRehash(text))) {
        throw new LogicError("Could not verify the hashed value's configuration.")
      }
    }
    this.pendingHashes.clear()
  }

  /** Fills and saves an existing model. */
  async update<Self extends Model, const T extends object = Row, Concrete extends Model = Model>(this: Self & { readonly $self?: Concrete }, attributes?: T & WriteAttributes<Concrete, T>): Promise<boolean> {
    if (!this.exists) return false
    return this.fill((attributes ?? {}) as Row).save()
  }

  /**
   * Deletes the model's row, or sets deleted_at with soft deletes. Returns false for a model that isn't saved, or
   * when a deleting listener cancels.
   */
  async delete(): Promise<boolean> {
    if (!this.exists) return false
    if ((await this.fireModelEvent('deleting')) === false) return false
    await this.performDeleteOnModel()
    await this.fireModelEvent('deleted', false)
    return true
  }

  /** save() without model events. */
  saveQuietly(): Promise<boolean> {
    return withoutModelEvents(() => this.save())
  }

  /** delete() without model events. */
  deleteQuietly(): Promise<boolean> {
    return withoutModelEvents(() => this.delete())
  }

  // ---------------------------------------------------------------- soft deletes

  /** True when the model is soft deleted. Only for models with `softDeletes = true`. */
  trashed(): boolean {
    this.assertSoftDeletes('trashed')
    const value = this.getAttribute(this.getDeletedAtColumn())
    return value !== null && value !== undefined
  }

  /** Clears deleted_at and saves. Fires restoring (can cancel) and restored. */
  async restore(): Promise<boolean> {
    this.assertSoftDeletes('restore')
    if ((await this.fireModelEvent('restoring')) === false) return false
    this.setAttribute(this.getDeletedAtColumn(), null)
    this.exists = true
    const saved = await this.save()
    await this.fireModelEvent('restored', false)
    return saved
  }

  /** Deletes the row for real, even with soft deletes. Fires forceDeleting (can cancel) and forceDeleted. */
  async forceDelete(): Promise<boolean> {
    if (!this.usesSoftDeletes()) return this.delete()
    if ((await this.fireModelEvent('forceDeleting')) === false) return false
    this.forceDeleting = true
    try {
      const deleted = await this.delete()
      if (deleted) await this.fireModelEvent('forceDeleted', false)
      return deleted
    } finally {
      this.forceDeleting = false
    }
  }

  isForceDeleting(): boolean {
    return this.forceDeleting
  }

  getQualifiedDeletedAtColumn(): string {
    return this.qualifyColumn(this.getDeletedAtColumn())
  }

  private assertSoftDeletes(method: string): void {
    if (!this.usesSoftDeletes()) {
      throw new LogicError(`${method}() needs soft deletes: set \`protected softDeletes = true\` on [${this.constructor.name}].`)
    }
  }

  /** Reloads the attributes and the loaded relations from the database (including a soft-deleted row). */
  async refresh(): Promise<this> {
    if (!this.exists) return this
    const fresh = await this.newModelQuery().whereKey(this.getKey()).firstOrFail()
    this.setRawAttributes(fresh.getAttributes(), true)
    // A pivot isn't a relation to reload: it stays as it was (Laravel's refresh() skips pivot values the same way).
    const loaded = Object.keys(this.relations).filter((name) => !(this.relations[name] instanceof Pivot))
    if (loaded.length) await this.load(loaded)
    return this
  }

  /** A fresh copy from the database, or undefined when the row is gone. */
  async fresh(): Promise<this | undefined> {
    if (!this.exists) return undefined
    return this.newModelQuery().whereKey(this.getKey()).first()
  }

  /** Updates updated_at (and saves). */
  async touch(): Promise<boolean> {
    if (!this.usesTimestamps()) return false
    this.updateTimestamps()
    return this.save()
  }

  /** column = column + amount in the database, mirrored on the model without marking it dirty. */
  async increment(column: string, amount = 1, extra: Row = {}): Promise<number> {
    return this.incrementOrDecrement(column, amount, extra)
  }

  async decrement(column: string, amount = 1, extra: Row = {}): Promise<number> {
    return this.incrementOrDecrement(column, -amount, extra)
  }

  /** Same table, connection and key. */
  is(other: Model | null | undefined): boolean {
    return !!other && other.getKey() === this.getKey() && other.getTable() === this.getTable() &&
      other.getConnectionName() === this.getConnectionName()
  }

  isNot(other: Model | null | undefined): boolean {
    return !this.is(other)
  }

  /** The current time, to the second (the storage precision). */
  freshTimestamp(): Date {
    const now = new Date()
    now.setMilliseconds(0)
    return now
  }

  updateTimestamps(): void {
    const time = this.freshTimestamp()
    const updated = this.getUpdatedAtColumn()
    const created = this.getCreatedAtColumn()
    if (updated && !this.isDirty(updated)) this.setAttribute(updated, time)
    if (!this.exists && created && !this.isDirty(created)) this.setAttribute(created, time)
  }

  protected async performInsert(query: Builder<this>): Promise<boolean> {
    if (this.usesUniqueIds()) this.setUniqueIds()
    if ((await this.fireModelEvent('creating')) === false) return false
    if (this.usesTimestamps()) this.updateTimestamps()
    await this.hashPendingAttributes()
    const attributes = this.getAttributes()
    if (this.getIncrementing()) {
      const id = await query.insertGetId(attributes, this.getKeyName())
      this.setAttribute(this.getKeyName(), id)
    } else {
      if (!Object.keys(attributes).length) return true
      await query.insert(attributes)
    }
    this.exists = true
    this.wasRecentlyCreated = true
    await this.fireModelEvent('created', false)
    return true
  }

  protected async performUpdate(query: Builder<this>): Promise<boolean> {
    if ((await this.fireModelEvent('updating')) === false) return false
    if (this.usesTimestamps()) this.updateTimestamps()
    await this.hashPendingAttributes()
    const dirty = this.getDirty()
    if (Object.keys(dirty).length) {
      await this.setKeysForSaveQuery(query).update(dirty)
      this.syncChanges()
      await this.fireModelEvent('updated', false)
    }
    return true
  }

  protected async finishSave(): Promise<void> {
    await this.fireModelEvent('saved', false)
    this.syncOriginal()
  }

  protected async performDeleteOnModel(): Promise<void> {
    if (this.usesSoftDeletes() && !this.forceDeleting) return this.runSoftDelete()
    await this.setKeysForSaveQuery(this.newModelQuery()).forceDelete()
    this.exists = false
  }

  /** deleted_at (and updated_at) = now, on this row only. The model still exists, as a trashed model. */
  protected async runSoftDelete(): Promise<void> {
    const time = this.freshTimestamp()
    const columns = [this.getDeletedAtColumn()]
    this.setAttribute(this.getDeletedAtColumn(), time)
    const updated = this.getUpdatedAtColumn()
    if (this.usesTimestamps() && updated) {
      this.setAttribute(updated, time)
      columns.push(updated)
    }
    const values = Object.fromEntries(columns.map((column) => [column, this.getAttributes()[column]]))
    await this.setKeysForSaveQuery(this.newModelQuery()).update(values)
    this.syncOriginalAttributes(...columns)
  }

  /** where key = the key the row was loaded with (the original, in case the key itself changed). */
  protected setKeysForSaveQuery(query: Builder<this>): Builder<this> {
    const key = Object.hasOwn(this.original, this.getKeyName()) ? this.original[this.getKeyName()] : this.getKey()
    if (key === undefined || key === null) throw new LogicError(`Model [${this.constructor.name}] has no primary key value.`)
    return query.where(this.getKeyName() as Column<this>, '=', key)
  }

  protected async incrementOrDecrement(column: string, amount: number, extra: Row): Promise<number> {
    // An unsaved model updates every row its global scopes allow (never trashed rows); a saved one updates its own row.
    if (!this.exists) return this.newQueryWithoutRelationships().increment(column, amount, extra)
    // As Laravel's: the model holds the new values first, so updating and updated listeners (observers) see them, and an
    // updating listener that returns false stops the write.
    this.forceFill({ ...extra, [column]: Number(this.getAttribute(column) ?? 0) + amount })
    if ((await this.fireModelEvent('updating')) === false) return 0
    const affected = await this.setKeysForSaveQuery(this.newModelQuery()).increment(column, amount, extra)
    this.syncChanges()
    await this.fireModelEvent('updated', false)
    this.syncOriginalAttributes(column, ...Object.keys(extra))
    return affected
  }

  /**
   * Dispatches 'eloquent.<event>: <Class>' with the model as payload. Halting events return false when a listener
   * returned false. A no-op without an EventDispatcher binding, or inside withoutEvents().
   */
  async fireModelEvent(event: ModelEvent, halt = true): Promise<boolean> {
    if (modelEventsMuted()) return true
    const dispatcher = eventDispatcher()
    if (!dispatcher) return true
    const name = modelEventName(event, this.constructor.name)
    if (halt) return (await dispatcher.until(name, [this])) !== false
    await dispatcher.dispatch(name, [this])
    return true
  }

  /** Whether any listener is registered for one of this model's events (retrieved is skipped when none is). */
  hasModelListeners(event: ModelEvent): boolean {
    return !modelEventsMuted() && (eventDispatcher()?.hasListeners(modelEventName(event, this.constructor.name)) ?? false)
  }

  // ---------------------------------------------------------------- relations

  /**
   * One related row holds this model's key: user.profile() → hasOne(Profile) (profiles.user_id = users.id).
   * @param foreignKey on the related table (default: this model's foreign key, e.g. user_id)
   * @param localKey on this model (default: the primary key)
   */
  hasOne<C extends typeof Model>(related: C, foreignKey?: string, localKey?: string): HasOne<InstanceType<C>, this> & Scopes<C> {
    const instance = this.newRelatedInstance(related)
    const relation = new HasOne(instance, this, instance.qualifyColumn(foreignKey ?? this.getForeignKey()), localKey ?? this.getKeyName())
    return relation as HasOne<InstanceType<C>, this> & Scopes<C>
  }

  /** Many related rows hold this model's key: post.comments() → hasMany(Comment) (comments.post_id = posts.id). */
  hasMany<C extends typeof Model>(related: C, foreignKey?: string, localKey?: string): HasMany<InstanceType<C>, this> & Scopes<C> {
    const instance = this.newRelatedInstance(related)
    const relation = new HasMany(instance, this, instance.qualifyColumn(foreignKey ?? this.getForeignKey()), localKey ?? this.getKeyName())
    return relation as HasMany<InstanceType<C>, this> & Scopes<C>
  }

  /**
   * This model holds the related model's key: post.author() → belongsTo(User, 'user_id').
   * @param foreignKey on this model (default: the related model's foreign key, e.g. user_id)
   * @param ownerKey on the related model (default: its primary key)
   * @param relation the loaded-relation name associate() sets (default: the name of the method that calls belongsTo(),
   * else the class in camelCase)
   */
  belongsTo<C extends typeof Model>(related: C, foreignKey?: string, ownerKey?: string, relation?: string): BelongsTo<InstanceType<C>, this> & Scopes<C> {
    // The method read just before, when it is the relation method calling this one (not one read earlier and done).
    const calledFrom = methodRead.model === this && methodRead.key !== undefined && isRelationMethod(methodRead.fn, methodRead.key) ? methodRead.key : undefined
    methodRead.model = undefined
    methodRead.key = undefined
    methodRead.fn = undefined
    const instance = this.newRelatedInstance(related)
    const belongsTo = new BelongsTo(instance, this, foreignKey ?? instance.getForeignKey(), ownerKey ?? instance.getKeyName(), relation ?? calledFrom)
    return belongsTo as BelongsTo<InstanceType<C>, this> & Scopes<C>
  }

  /**
   * Many-to-many through a pivot table: post.tags() → belongsToMany(Tag) over post_tag (post_id, tag_id).
   * @param table default: the two singular snake names in alphabetical order (post_tag)
   * @param foreignPivotKey the pivot column pointing at this model (default: post_id)
   * @param relatedPivotKey the pivot column pointing at the related model (default: tag_id)
   */
  belongsToMany<C extends typeof Model>(
    related: C,
    table?: string,
    foreignPivotKey?: string,
    relatedPivotKey?: string,
    parentKey?: string,
    relatedKey?: string,
  ): BelongsToMany<InstanceType<C>, this> & Scopes<C> {
    const instance = this.newRelatedInstance(related)
    const joining = table ?? [Str.snake(this.constructor.name), Str.snake(related.name)].sort().join('_').toLowerCase()
    const relation = new BelongsToMany(
      instance,
      this,
      joining,
      foreignPivotKey ?? this.getForeignKey(),
      relatedPivotKey ?? instance.getForeignKey(),
      parentKey ?? this.getKeyName(),
      relatedKey ?? instance.getKeyName(),
    )
    return relation as BelongsToMany<InstanceType<C>, this> & Scopes<C>
  }

  /**
   * Related rows through an intermediate model: country.posts() → hasManyThrough(Post, User).
   * @param firstKey on the through table (default: this model's foreign key, country_id)
   * @param secondKey on the related table (default: the through model's foreign key, user_id)
   */
  hasManyThrough<C extends typeof Model, T extends typeof Model>(
    related: C,
    through: T,
    firstKey?: string,
    secondKey?: string,
    localKey?: string,
    secondLocalKey?: string,
  ): HasManyThrough<InstanceType<C>, this, InstanceType<T>> & Scopes<C> {
    const instance = this.newRelatedInstance(related)
    const throughParent = this.newRelatedInstance(through)
    const relation = new HasManyThrough(
      instance,
      this,
      throughParent,
      firstKey ?? this.getForeignKey(),
      secondKey ?? throughParent.getForeignKey(),
      localKey ?? this.getKeyName(),
      secondLocalKey ?? throughParent.getKeyName(),
    )
    return relation as HasManyThrough<InstanceType<C>, this, InstanceType<T>> & Scopes<C>
  }

  /** A polymorphic one-to-one: user.image() → morphOne(Image, 'imageable') (images.imageable_id/_type). */
  morphOne<C extends typeof Model>(related: C, name: string, type?: string, id?: string, localKey?: string): MorphOne<InstanceType<C>, this> & Scopes<C> {
    const instance = this.newRelatedInstance(related)
    const relation = new MorphOne(instance, this, instance.qualifyColumn(type ?? `${name}_type`), instance.qualifyColumn(id ?? `${name}_id`), localKey ?? this.getKeyName())
    return relation as MorphOne<InstanceType<C>, this> & Scopes<C>
  }

  /** A polymorphic one-to-many: post.comments() → morphMany(Comment, 'commentable'). */
  morphMany<C extends typeof Model>(related: C, name: string, type?: string, id?: string, localKey?: string): MorphMany<InstanceType<C>, this> & Scopes<C> {
    const instance = this.newRelatedInstance(related)
    const relation = new MorphMany(instance, this, instance.qualifyColumn(type ?? `${name}_type`), instance.qualifyColumn(id ?? `${name}_id`), localKey ?? this.getKeyName())
    return relation as MorphMany<InstanceType<C>, this> & Scopes<C>
  }

  /**
   * The inverse of morphOne/morphMany: comment.commentable() → morphTo('commentable'). The name is required
   * (Laravel reads it from the calling method, which JavaScript can't do reliably).
   */
  morphTo<R extends Model = Model>(name: string, type?: string, id?: string, ownerKey?: string): MorphTo<R, this> {
    const typeColumn = type ?? `${name}_type`
    const value = this.getAttribute(typeColumn)
    const related = (value ? this.newRelatedInstance(resolveMorphClass(String(value))) : this.newInstance()) as unknown as R
    return new MorphTo<R, this>(related, this, id ?? `${name}_id`, typeColumn, ownerKey, name)
  }

  /** The value stored in *_type columns for this model: its morph map alias, or its class name. */
  getMorphClass(): string {
    const cls = this.constructor as typeof Model
    return getMorphAlias(cls) ?? cls.name
  }

  /** The pivot row of a model loaded through belongsToMany (tag.pivot.getAttribute('created_at')). */
  get pivot(): Model | undefined {
    return this.relations.pivot as Model | undefined
  }

  /** A related model instance on this model's connection when it has none of its own. */
  protected newRelatedInstance<C extends typeof Model>(related: C): InstanceType<C> {
    const instance = new related() as InstanceType<C>
    if (!instance.getConnectionName()) instance.setConnection(this.getConnectionName())
    return instance
  }

  /** Whether the model has a relation method called `name` (Laravel's isRelation()). */
  isRelation(name: string): boolean {
    return !(name in Model.prototype) && methodOf(this, name) !== undefined
  }

  /** Calls the relation method `name` (post.comments()) and checks that it returns a relation. */
  getRelationInstance(name: string): Relation {
    if (name in Model.prototype) throw new RelationNotFoundError(this.constructor.name, name)
    const method = methodOf(this, name)
    const relation = method?.call(this)
    if (!(relation instanceof Relation)) throw new RelationNotFoundError(this.constructor.name, name)
    relation.relationName = name
    return relation
  }

  /**
   * A loaded relation, typed from the relation method: post.getRelation('author') is User | null,
   * post.getRelation('comments') is EloquentCollection<Comment>. Throws RelationNotLoadedError when it isn't loaded
   * (JavaScript can't lazy-load synchronously: use with(), load() or post.comments().get()).
   */
  getRelation<K extends RelationNames<this>>(name: K): RelationValue<this, K> {
    if (!Object.hasOwn(this.relations, name)) throw new RelationNotLoadedError(this.constructor.name, name)
    return this.relations[name] as RelationValue<this, K>
  }

  /** Eager loads relations onto this model: await post.load('comments.author'). */
  async load<Self extends Model, const S extends readonly LooseSpec[], Concrete extends Model = Model>(this: Self & { readonly $self?: Concrete }, ...relations: EagerLoads<Concrete, S>): Promise<WithLoaded<Self, LoadedTree<S>>> {
    await this.newCollection([this]).load(...(relations as readonly LooseSpec[] as never[]))
    return this as WithLoaded<Self, LoadedTree<S>>
  }

  /** Loads only the relations that aren't loaded yet (nested paths are followed into loaded relations). */
  async loadMissing<Self extends Model, const S extends readonly string[], Concrete extends Model = Model>(this: Self & { readonly $self?: Concrete }, ...relations: EagerLoads<Concrete, S>): Promise<WithLoaded<Self, LoadedTree<S>>> {
    await this.newCollection([this]).loadMissing(...(relations as readonly string[] as never[]))
    return this as WithLoaded<Self, LoadedTree<S>>
  }

  /** Loads <relation>_count attributes: await post.loadCount('comments'). */
  async loadCount<Self extends Model, const S extends readonly LooseSpec[], Concrete extends Model = Model>(this: Self & { readonly $self?: Concrete }, ...relations: Aggregates<Concrete, S>): Promise<Self> {
    await this.newCollection([this]).loadCount(...(relations as readonly LooseSpec[] as never[]))
    return this
  }

  /** Loads an aggregate of a relation as an attribute (Laravel's loadAggregate()): see withAggregate(). */
  async loadAggregate<Self extends Model, const S extends LooseSpec | readonly LooseSpec[], Concrete extends Model = Model>(this: Self & { readonly $self?: Concrete }, relations: AggregateSpecs<Concrete, S>, column: string | Expression, fn?: string): Promise<Self> {
    await this.newCollection([this]).loadAggregate(relations as never, column, fn)
    return this
  }

  /** Loads <relation>_sum_<column>: await user.loadSum('orders', 'price'). */
  loadSum<Self extends Model, const S extends LooseSpec | readonly LooseSpec[], Concrete extends Model = Model>(this: Self & { readonly $self?: Concrete }, relations: AggregateSpecs<Concrete, S>, column: string | Expression): Promise<Self> {
    return this.loadAggregate(relations as never, column, 'sum')
  }

  loadAvg<Self extends Model, const S extends LooseSpec | readonly LooseSpec[], Concrete extends Model = Model>(this: Self & { readonly $self?: Concrete }, relations: AggregateSpecs<Concrete, S>, column: string | Expression): Promise<Self> {
    return this.loadAggregate(relations as never, column, 'avg')
  }

  loadMin<Self extends Model, const S extends LooseSpec | readonly LooseSpec[], Concrete extends Model = Model>(this: Self & { readonly $self?: Concrete }, relations: AggregateSpecs<Concrete, S>, column: string | Expression): Promise<Self> {
    return this.loadAggregate(relations as never, column, 'min')
  }

  loadMax<Self extends Model, const S extends LooseSpec | readonly LooseSpec[], Concrete extends Model = Model>(this: Self & { readonly $self?: Concrete }, relations: AggregateSpecs<Concrete, S>, column: string | Expression): Promise<Self> {
    return this.loadAggregate(relations as never, column, 'max')
  }

  /** Loads a boolean <relation>_exists. */
  loadExists<Self extends Model, const S extends readonly LooseSpec[], Concrete extends Model = Model>(this: Self & { readonly $self?: Concrete }, ...relations: Aggregates<Concrete, S>): Promise<Self> {
    return this.loadAggregate(relations as never, '*', 'exists')
  }

  /**
   * The collection queries of this model return (Laravel's newCollection()): an EloquentCollection. Override it to
   * return a subclass with your own methods.
   */
  newCollection<T extends Model>(this: T, models: T[] = []): EloquentCollection<T> {
    return new EloquentCollection(models)
  }

  // ---------------------------------------------------------------- relations storage

  /** Stores a loaded relation (eager loading and load() use this). */
  setRelation(name: string, value: unknown): this {
    this.relations[name] = value
    return this
  }

  relationLoaded(name: string): boolean {
    return Object.hasOwn(this.relations, name)
  }

  unsetRelation(name: string): this {
    delete this.relations[name]
    return this
  }

  getRelations(): Record<string, unknown> {
    return { ...this.relations }
  }

  // ---------------------------------------------------------------- serialization

  getHidden(): string[] {
    return [...this.hidden]
  }

  setHidden(hidden: string[]): this {
    this.hidden = [...hidden]
    return this
  }

  getVisible(): string[] {
    return [...this.visible]
  }

  setVisible(visible: string[]): this {
    this.visible = [...visible]
    return this
  }

  /** Hides attributes for this instance only. */
  makeHidden(...attributes: Array<string | string[]>): this {
    const names = attributes.flat()
    this.hidden = [...new Set([...this.hidden, ...names])]
    this.visible = this.visible.filter((name) => !names.includes(name))
    return this
  }

  /** Un-hides attributes for this instance only. */
  makeVisible(...attributes: Array<string | string[]>): this {
    const names = attributes.flat()
    this.hidden = this.hidden.filter((name) => !names.includes(name))
    if (this.visible.length) this.visible = [...new Set([...this.visible, ...names])]
    return this
  }

  getAppends(): string[] {
    return [...this.appends]
  }

  setAppends(appends: string[]): this {
    this.appends = [...appends]
    return this
  }

  /** Adds accessor-only attributes to the serialized form of this instance. */
  append(...attributes: Array<string | string[]>): this {
    this.appends = [...new Set([...this.appends, ...attributes.flat()])]
    return this
  }

  /**
   * Attributes (through accessors and casts, dates as ISO strings), appends and loaded relations, minus hidden ones.
   * A model met again while its own toArray() runs (a child chaperone() pointed back at it) gives its attributes only.
   */
  toArray(): Row {
    if (serializing.has(this)) return this.attributesToArray()
    serializing.add(this)
    try {
      return { ...this.attributesToArray(), ...this.relationsToArray() }
    } finally {
      serializing.delete(this)
    }
  }

  toJSON(): Row {
    return this.toArray()
  }

  attributesToArray(): Row {
    const casts = this.getCasts()
    const result: Row = {}
    for (const [key, raw] of Object.entries(this.arrayable(this.getAttributes()))) {
      const accessor = this.mutatorFor('get', key)
      if (accessor) result[key] = this.serializeValue(accessor.call(this, raw))
      else if (casts[key] !== undefined) result[key] = this.serializeValue(this.castAttribute(key, raw))
      else result[key] = raw
    }
    for (const key of this.appends) {
      if (this.isArrayableKey(key)) result[key] = this.serializeValue(this.getAttribute(key))
    }
    return result
  }

  /** Loaded relations under their snake_case names: a model → its array, a collection → an array of arrays. */
  relationsToArray(): Row {
    const result: Row = {}
    for (const [name, value] of Object.entries(this.relations)) {
      const key = Str.snake(name)
      if (!this.isArrayableKey(key)) continue
      if (value === null || value === undefined) result[key] = null
      else if (value instanceof Collection) result[key] = value.toArray()
      else if (typeof (value as { toArray?: unknown }).toArray === 'function') result[key] = (value as { toArray(): unknown }).toArray()
      else result[key] = value
    }
    return result
  }

  protected serializeValue(value: unknown): unknown {
    if (value instanceof Date) return serializeDate(value)
    if (value instanceof Collection) return value.toArray()
    return value
  }

  private isArrayableKey(key: string): boolean {
    if (this.visible.length && !this.visible.includes(key)) return false
    return !this.hidden.includes(key)
  }

  private arrayable(values: Row): Row {
    return Object.fromEntries(Object.entries(values).filter(([key]) => this.isArrayableKey(key)))
  }
}

setModelBaseClass(Model)

/** Eager loads relations onto models you already have (Laravel's $collection->load()). */
export async function loadRelations<M extends Model>(models: Iterable<M>, ...relations: EagerLoadSpec[]): Promise<M[]> {
  const list = [...models]
  if (!list.length) return list
  await list[0]!.newQueryWithoutRelationships().with(...relations).eagerLoadRelations(list)
  return list
}

/** A row of a belongsToMany pivot table, available as related.pivot (unguarded, no key, no timestamps by default). */
export class Pivot extends Model {
  protected override guarded: string[] = []
  override incrementing = false
  override timestamps = false
}
