import type { Operator, Row } from '@orieljs/contracts'
import { Collection } from '@orieljs/collections'
import { Str } from '@orieljs/support'
import { ModelNotFoundError, QueryError } from '../errors'
import { Builder as QueryBuilder, type ColumnRef, type DateWhereArgs, type Direction, type Where, type WhereBoolean } from '../Query/Builder'
import { Expression } from '../Query/Expression'
import { formatDateTime } from '../Query/values'
import type { CastDefinition } from './casts'
import type { EloquentCollection } from './Collection'
import type { Model } from './Model'
import { withoutRelationConstraints } from './Relations/constraints'
import type { Relation } from './Relations/Relation'
import type { GlobalScope } from './Scope'
import { SoftDeletingScope } from './SoftDeletingScope'
import type { Column } from './types'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRelation = Relation<any, any, any>
/** A constraint on an eager load, withCount() or whereHas(): (query) => query.where(…). */
export type RelationConstraint = (query: AnyRelation) => unknown
/** with('author'), with(['author', 'comments.user']), with({ comments: (q) => q.latest() }), with('author:id,name'). */
export type EagerLoadSpec = string | string[] | Record<string, RelationConstraint>

type AnyFunction = (...args: unknown[]) => unknown

/** Unknown properties of an Eloquent builder resolve to the model's local scopes: query.published() → scopePublished. */
const handler: ProxyHandler<Builder<Model>> = {
  get(target, key, receiver) {
    if (typeof key === 'symbol' || key in target) return Reflect.get(target, key, receiver)
    const scope = target.localScope(key)
    if (!scope) return undefined
    return (...args: unknown[]) => (receiver as Builder<Model>).callScope((query) => scope.call(target.model.constructor, query, ...args))
  },
}

/** Unique-constraint violations on each driver (createOrFirst()). */
function isUniqueViolation(error: unknown): boolean {
  const cause = (error instanceof QueryError ? error.cause : error) as { code?: unknown; errno?: unknown; message?: unknown } | undefined
  return cause?.code === '23505' || cause?.errno === 1062 || cause?.code === 'ER_DUP_ENTRY' ||
    /UNIQUE constraint failed/.test(String(cause?.message ?? ''))
}

/**
 * Eloquent's builder: the query builder of one model class. Rows come back as hydrated models, global scopes are
 * applied when the query runs (grouped so an orWhere can't escape them), and unknown methods call the model's local
 * scopes. Everything the query builder does (pagination, chunk, lazy, …) returns models here.
 */
export class Builder<M extends Model = Model> extends QueryBuilder<M> {
  readonly model: M
  protected scopes = new Map<string, GlobalScope>()
  protected removedScopes: string[] = []
  protected eagerLoad = new Map<string, RelationConstraint | undefined>()
  /** Casts for the selected columns (withCasts()), merged into every model this query hydrates. */
  protected selectCasts: Record<string, CastDefinition> = {}

  constructor(model: M) {
    super(model.getConnection(), model.getTable())
    this.model = model
    return new Proxy(this, handler as ProxyHandler<this>)
  }

  getModel(): M {
    return this.model
  }

  // ---------------------------------------------------------------- scopes

  /** The model class's static scope<Name> method for a builder method name, if any. */
  localScope(name: string): AnyFunction | undefined {
    const scope: unknown = Reflect.get(this.model.constructor, `scope${Str.studly(name)}`)
    return typeof scope === 'function' ? (scope as AnyFunction) : undefined
  }

  /** Runs a scope; the wheres it adds are grouped when they contain an "or" (Laravel's callScope). */
  callScope(scope: (query: this) => unknown): this {
    const before = this.wheres.length
    const result = scope(this)
    if (this.wheres.length > before) this.addNewWheresWithinGroup(before)
    return result === undefined || result === null ? this : (result as this)
  }

  withGlobalScope(name: string, scope: GlobalScope): this {
    this.scopes.set(name, scope)
    return this
  }

  /** Removes a global scope by name or Scope class. */
  withoutGlobalScope(scope: string | (abstract new (...args: never[]) => unknown)): this {
    const name = typeof scope === 'string' ? scope : scope.name
    this.removedScopes.push(name)
    this.scopes.delete(name)
    return this
  }

  /** Removes every global scope, or the given ones. */
  withoutGlobalScopes(scopes?: Array<string | (abstract new (...args: never[]) => unknown)>): this {
    if (!scopes) {
      this.removedScopes.push(...this.scopes.keys())
      this.scopes.clear()
    } else {
      for (const scope of scopes) this.withoutGlobalScope(scope)
    }
    return this
  }

  removedScopeNames(): string[] {
    return [...this.removedScopes]
  }

  /** A copy of this query with every global scope applied (Laravel's applyScopes()). */
  applyScopes(): this {
    if (!this.scopes.size) return this
    const query = this.clone() as this
    for (const scope of this.scopes.values()) {
      query.callScope((builder) => (typeof scope === 'function' ? scope(builder) : scope.apply(builder, this.model)))
    }
    query.scopes = new Map()
    return query
  }

  /** Groups [0, count) and [count, …) separately when either contains an "or", so scopes combine with "and". */
  protected addNewWheresWithinGroup(count: number): void {
    const all = this.wheres
    this.wheres = []
    this.groupWhereSlice(all.slice(0, count))
    this.groupWhereSlice(all.slice(count))
  }

  private groupWhereSlice(slice: Where[]): void {
    if (!slice.length) return
    if (slice.some((where) => where.boolean === 'or')) {
      const nested = new QueryBuilder<Row>(this.connection)
      nested.wheres = slice
      this.wheres.push({ type: 'nested', query: nested, not: false, boolean: slice[0]!.boolean })
    } else {
      this.wheres.push(...slice)
    }
  }

  // ---------------------------------------------------------------- typed constraints (Column<M> names)

  override where(column: Column<M> | Expression, value: unknown): this
  override where(column: Column<M> | Expression, operator: Operator | string, value: unknown): this
  override where(conditions: Row): this
  override where(callback: (query: this) => unknown): this
  override where(...args: unknown[]): this {
    return Reflect.apply(QueryBuilder.prototype.where, this, args) as this
  }

  override orWhere(column: Column<M> | Expression, value: unknown): this
  override orWhere(column: Column<M> | Expression, operator: Operator | string, value: unknown): this
  override orWhere(conditions: Row): this
  override orWhere(callback: (query: this) => unknown): this
  override orWhere(...args: unknown[]): this {
    return Reflect.apply(QueryBuilder.prototype.orWhere, this, args) as this
  }

  override whereIn(column: Column<M> | Expression, values: readonly unknown[] | QueryBuilder<unknown>): this {
    return super.whereIn(column, values)
  }

  override whereNotIn(column: Column<M> | Expression, values: readonly unknown[] | QueryBuilder<unknown>): this {
    return super.whereNotIn(column, values)
  }

  override whereNull(columns: Column<M> | Expression | Array<Column<M> | Expression>): this {
    return super.whereNull(columns)
  }

  override whereNotNull(columns: Column<M> | Expression | Array<Column<M> | Expression>): this {
    return super.whereNotNull(columns)
  }

  override whereBetween(column: Column<M> | Expression, values: readonly [unknown, unknown]): this {
    return super.whereBetween(column, values)
  }

  override whereDate(column: Column<M> | Expression, ...args: DateWhereArgs): this {
    return super.whereDate(column, ...args)
  }

  override orWhereDate(column: Column<M> | Expression, ...args: DateWhereArgs): this {
    return super.orWhereDate(column, ...args)
  }

  override whereTime(column: Column<M> | Expression, ...args: DateWhereArgs): this {
    return super.whereTime(column, ...args)
  }

  override orWhereTime(column: Column<M> | Expression, ...args: DateWhereArgs): this {
    return super.orWhereTime(column, ...args)
  }

  override whereDay(column: Column<M> | Expression, ...args: DateWhereArgs): this {
    return super.whereDay(column, ...args)
  }

  override orWhereDay(column: Column<M> | Expression, ...args: DateWhereArgs): this {
    return super.orWhereDay(column, ...args)
  }

  override whereMonth(column: Column<M> | Expression, ...args: DateWhereArgs): this {
    return super.whereMonth(column, ...args)
  }

  override orWhereMonth(column: Column<M> | Expression, ...args: DateWhereArgs): this {
    return super.orWhereMonth(column, ...args)
  }

  override whereYear(column: Column<M> | Expression, ...args: DateWhereArgs): this {
    return super.whereYear(column, ...args)
  }

  override orWhereYear(column: Column<M> | Expression, ...args: DateWhereArgs): this {
    return super.orWhereYear(column, ...args)
  }

  override whereLike(column: Column<M> | Expression, value: string, caseSensitive = false, boolean: WhereBoolean = 'and', not = false): this {
    return super.whereLike(column, value, caseSensitive, boolean, not)
  }

  override orWhereLike(column: Column<M> | Expression, value: string, caseSensitive = false): this {
    return super.orWhereLike(column, value, caseSensitive)
  }

  override whereNotLike(column: Column<M> | Expression, value: string, caseSensitive = false, boolean: WhereBoolean = 'and'): this {
    return super.whereNotLike(column, value, caseSensitive, boolean)
  }

  override orWhereNotLike(column: Column<M> | Expression, value: string, caseSensitive = false): this {
    return super.orWhereNotLike(column, value, caseSensitive)
  }

  override orderBy(column: Column<M> | Expression, direction: Direction | Uppercase<Direction> = 'asc'): this {
    return super.orderBy(column, direction)
  }

  /** Newest first by the model's created_at column (or the given one). */
  override latest(column?: Column<M> | Expression): this {
    return super.latest(column ?? this.model.getCreatedAtColumn() ?? 'created_at')
  }

  override oldest(column?: Column<M> | Expression): this {
    return super.oldest(column ?? this.model.getCreatedAtColumn() ?? 'created_at')
  }

  override select(...columns: Array<Column<M> | Expression | Array<Column<M> | Expression>>): this {
    return super.select(...columns)
  }

  /** where key = id (or key in ids). */
  whereKey(id: unknown): this {
    if (Array.isArray(id)) return super.whereIn(this.model.getQualifiedKeyName(), id)
    return super.where(this.model.getQualifiedKeyName(), '=', id)
  }

  whereKeyNot(id: unknown): this {
    if (Array.isArray(id)) return super.whereNotIn(this.model.getQualifiedKeyName(), id)
    return super.where(this.model.getQualifiedKeyName(), '!=', id)
  }

  // ---------------------------------------------------------------- reading

  /** The models, in the model's collection (an EloquentCollection). */
  override async get(): Promise<EloquentCollection<M>> {
    return (await super.get()) as EloquentCollection<M>
  }

  protected override newCollection(models: M[]): EloquentCollection<M> {
    return this.model.newCollection(models)
  }

  /** chunk() with each chunk in the model's collection. */
  override chunk(count: number, callback: (models: EloquentCollection<M>, page: number) => unknown): Promise<boolean> {
    return super.chunk(count, callback as (results: Collection<M>, page: number) => unknown)
  }

  override chunkById(count: number, callback: (models: EloquentCollection<M>, page: number) => unknown, column?: string, alias?: string): Promise<boolean> {
    return super.chunkById(count, callback as (results: Collection<M>, page: number) => unknown, column, alias)
  }

  /** Runs the query, hydrates models, fires their retrieved events and eager loads the with() relations. */
  override async runSelect(): Promise<M[]> {
    const query = this.applyScopes()
    const rows = (await QueryBuilder.prototype.runSelect.call(query)) as unknown as Row[]
    const models = query.hydrate(rows)
    if (models.length && this.model.hasModelListeners('retrieved')) {
      for (const model of models) await model.fireModelEvent('retrieved', false)
    }
    // The scoped copy's eager loads: a global scope may add with() relations of its own.
    if (models.length && query.eagerLoad.size) await query.eagerLoadRelations(models)
    return models
  }

  // ---------------------------------------------------------------- eager loading

  /**
   * Relations to load with the results, one query per relation (and per nesting level):
   * with('author'), with('comments.author'), with({ comments: (q) => q.where('approved', true) }), with('author:id,name').
   */
  with(...relations: EagerLoadSpec[]): this {
    for (const spec of relations) {
      if (typeof spec === 'string') this.addEagerLoad(spec, undefined)
      else if (Array.isArray(spec)) for (const name of spec) this.addEagerLoad(name, undefined)
      else for (const [name, constraint] of Object.entries(spec)) this.addEagerLoad(name, constraint)
    }
    return this
  }

  /** Removes eager loads (including the model's default `with`). */
  without(...relations: string[]): this {
    for (const name of relations) {
      for (const key of [...this.eagerLoad.keys()]) if (key === name || key.startsWith(`${name}.`)) this.eagerLoad.delete(key)
    }
    return this
  }

  getEagerLoads(): Map<string, RelationConstraint | undefined> {
    return new Map(this.eagerLoad)
  }

  /** Loads every top-level with() relation onto the models (nested ones are passed down to each relation query). */
  async eagerLoadRelations(models: M[]): Promise<M[]> {
    for (const [name, constraint] of this.eagerLoad) {
      if (!name.includes('.')) await this.eagerLoadRelation(models, name, constraint)
    }
    return models
  }

  /** The relation instance for a name, without its per-parent constraints. */
  getRelation(name: string): AnyRelation {
    return withoutRelationConstraints(() => this.model.newInstance().getRelationInstance(name))
  }

  protected async eagerLoadRelation(models: M[], name: string, constraint: RelationConstraint | undefined): Promise<void> {
    const relation = this.getRelation(name)
    relation.addEagerConstraints(models)
    constraint?.(relation)
    relation.limitEagerPerParent()
    const nested = this.relationsNestedUnder(name)
    if (Object.keys(nested).length) relation.with(nested)
    relation.initRelation(models, name)
    relation.match(models, (await relation.getEager()).all(), name)
  }

  private addEagerLoad(spec: string, constraint: RelationConstraint | undefined): void {
    const [path = '', columns] = spec.split(':')
    const name = path.trim()
    let callback = constraint
    if (columns) {
      const selected = columns.split(',').map((column) => column.trim())
      callback = (query) => {
        query.select(...selected)
        constraint?.(query)
      }
    }
    const segments = name.split('.')
    for (let i = 1; i < segments.length; i++) {
      const parent = segments.slice(0, i).join('.')
      if (!this.eagerLoad.has(parent)) this.eagerLoad.set(parent, undefined)
    }
    this.eagerLoad.set(name, callback)
  }

  private relationsNestedUnder(name: string): Record<string, RelationConstraint> {
    const nested: Record<string, RelationConstraint> = {}
    for (const [key, constraint] of this.eagerLoad) {
      if (key.startsWith(`${name}.`)) nested[key.slice(name.length + 1)] = constraint ?? (() => undefined)
    }
    return nested
  }

  // ---------------------------------------------------------------- relation counts and existence

  /**
   * Adds `<relation>_count` columns: withCount('comments'), withCount({ comments: (q) => q.where('approved', true) }),
   * withCount('comments as approved_count'). Global scopes of the related model (soft deletes) apply.
   */
  withCount(...relations: EagerLoadSpec[]): this {
    return this.withAggregate(relations, '*', 'count')
  }

  /** Adds `<relation>_sum_<column>`: withSum('orders', 'price'), withSum({ 'orders as paid': (q) => … }, 'price'). */
  withSum(relations: EagerLoadSpec | EagerLoadSpec[], column: string | Expression): this {
    return this.withAggregate(relations, column, 'sum')
  }

  /** Adds `<relation>_avg_<column>`. */
  withAvg(relations: EagerLoadSpec | EagerLoadSpec[], column: string | Expression): this {
    return this.withAggregate(relations, column, 'avg')
  }

  /** Adds `<relation>_min_<column>`. */
  withMin(relations: EagerLoadSpec | EagerLoadSpec[], column: string | Expression): this {
    return this.withAggregate(relations, column, 'min')
  }

  /** Adds `<relation>_max_<column>`. */
  withMax(relations: EagerLoadSpec | EagerLoadSpec[], column: string | Expression): this {
    return this.withAggregate(relations, column, 'max')
  }

  /** Adds a boolean `<relation>_exists`: withExists('comments'). */
  withExists(...relations: EagerLoadSpec[]): this {
    return this.withAggregate(relations, '*', 'exists')
  }

  /**
   * Laravel's withAggregate(): a correlated subquery per relation, `select <fn>(<related column>) … as <alias>`, the
   * alias being `<relation>_<fn>_<column>` unless the relation is named `'orders as alias'`. The relation's
   * constraint and the related model's global scopes apply; orderings are dropped. 'exists' selects
   * `exists (…)`, cast to a boolean. Without a function the column's first value is selected.
   */
  withAggregate(relations: EagerLoadSpec | EagerLoadSpec[], column: string | Expression, fn?: string): this {
    const specs = this.normalizeRelationSpecs([relations].flat() as EagerLoadSpec[])
    if (!specs.length) return this
    if (!this.columns.length) this.columns = [`${this.model.getTable()}.*`]
    for (const [spec, constraint] of specs) {
      const [rawName = '', as] = spec.split(/\s+as\s+/i)
      const name = rawName.trim()
      const relation = this.getRelation(name)
      const query = relation.getRelationExistenceQuery(relation.getRelated().newQueryWithoutRelationships(), this)
      // Qualified after the existence query: on a self-referencing relation the related table has taken its alias.
      const target = column instanceof Expression
        ? column
        : new Expression(column === '*' ? '*' : this.connection.compile(this.grammar.wrap(query.getModel().qualifyColumn(column))).sql)
      const expression = fn && fn !== 'exists' ? new Expression(`${fn}(${target.value})`, target.bindings) : target
      query.select(expression)
      query.wheres.push(...relation.wheres)
      if (constraint) query.callScope((q) => constraint(q as unknown as AnyRelation))
      const scoped = query.applyScopes()
      scoped.orders = []
      if (scoped.columns.length > 1) scoped.columns = [scoped.columns[0]!]
      const columnName = (column instanceof Expression ? column.value : column).toLowerCase()
      const alias = as?.trim() ?? Str.snake(`${name} ${fn ?? ''} ${columnName}`.replace(/[^\p{L}\p{N}\s_]/gu, ''))
      if (fn === 'exists') {
        this.columns.push({ query: scoped, as: alias, exists: true })
        this.withCasts({ [alias]: 'bool' })
      } else {
        this.selectSub(fn ? scoped : scoped.limit(1), alias)
      }
    }
    return this
  }

  /** Casts for selected columns, as if the model declared them: withCasts({ orders_sum_price: 'float' }). */
  withCasts(casts: Readonly<Record<string, CastDefinition>>): this {
    this.selectCasts = { ...this.selectCasts, ...casts }
    return this
  }

  /**
   * Rows that have related rows: has('comments'), has('comments', '>=', 3), has('comments.author').
   * Uses `exists (…)` for the common "at least one"/"none" cases and a count subquery otherwise.
   */
  has(relation: string, operator = '>=', count = 1, boolean: 'and' | 'or' = 'and', callback?: RelationConstraint): this {
    if (relation.includes('.')) return this.hasNested(relation, operator, count, boolean, callback)
    const instance = this.getRelation(relation)
    const useExists = (operator === '>=' || operator === '<') && count === 1
    const query = useExists
      ? instance.getRelationExistenceQuery(instance.getRelated().newQueryWithoutRelationships(), this)
      : instance.getRelationExistenceCountQuery(instance.getRelated().newQueryWithoutRelationships(), this)
    query.wheres.push(...instance.wheres)
    if (callback) query.callScope((q) => callback(q as unknown as AnyRelation))
    const scoped = query.applyScopes()
    if (useExists) return this.whereExists(scoped, boolean, operator === '<')
    return this.whereSub(scoped, operator, count, boolean)
  }

  orHas(relation: string, operator = '>=', count = 1): this {
    return this.has(relation, operator, count, 'or')
  }

  doesntHave(relation: string, boolean: 'and' | 'or' = 'and', callback?: RelationConstraint): this {
    return this.has(relation, '<', 1, boolean, callback)
  }

  orDoesntHave(relation: string): this {
    return this.doesntHave(relation, 'or')
  }

  /** Rows with related rows matching the callback: whereHas('comments', (q) => q.where('approved', true)). */
  whereHas(relation: string, callback?: RelationConstraint, operator = '>=', count = 1): this {
    return this.has(relation, operator, count, 'and', callback)
  }

  orWhereHas(relation: string, callback?: RelationConstraint, operator = '>=', count = 1): this {
    return this.has(relation, operator, count, 'or', callback)
  }

  whereDoesntHave(relation: string, callback?: RelationConstraint): this {
    return this.doesntHave(relation, 'and', callback)
  }

  orWhereDoesntHave(relation: string, callback?: RelationConstraint): this {
    return this.doesntHave(relation, 'or', callback)
  }

  /** has('comments.author'): whereHas('comments', q => q.has('author')) */
  private hasNested(relation: string, operator: string, count: number, boolean: 'and' | 'or', callback?: RelationConstraint): this {
    const [first = '', ...rest] = relation.split('.')
    return this.has(first, '>=', 1, boolean, (query) => {
      query.has(rest.join('.'), operator, count, 'and', callback)
    })
  }

  private normalizeRelationSpecs(relations: EagerLoadSpec[]): Array<[string, RelationConstraint | undefined]> {
    const specs: Array<[string, RelationConstraint | undefined]> = []
    for (const spec of relations) {
      if (typeof spec === 'string') specs.push([spec, undefined])
      else if (Array.isArray(spec)) for (const name of spec) specs.push([name, undefined])
      else specs.push(...Object.entries(spec))
    }
    return specs
  }

  /** Models from raw rows, marked as existing. */
  hydrate(rows: readonly Row[]): M[] {
    const casts = Object.keys(this.selectCasts).length ? this.selectCasts : undefined
    return rows.map((row) => {
      const model = this.model.newFromBuilder(row) as M
      return casts ? model.mergeCasts(casts) : model
    })
  }

  override async aggregate(fn: 'count' | 'min' | 'max' | 'sum' | 'avg', column: ColumnRef): Promise<unknown> {
    return QueryBuilder.prototype.aggregate.call(this.applyScopes(), fn, column)
  }

  override async exists(): Promise<boolean> {
    return QueryBuilder.prototype.exists.call(this.applyScopes())
  }

  /** The column's values, through the model's casts and accessors. */
  override async pluck<V = unknown>(column: Column<M>): Promise<Collection<V>> {
    const query = this.applyScopes().clone()
    const rows = (await QueryBuilder.prototype.runSelect.call(query.select(column))) as unknown as Row[]
    const key = column.includes('.') ? column.slice(column.lastIndexOf('.') + 1) : column
    return new Collection(rows.map((row) => this.model.newInstance().setRawAttributes({ [key]: row[key] }).getAttribute<V>(key)))
  }

  /** Whether `id` can't be one of the model's unique ids (not a UUID for HasUuids): it matches no row. */
  protected isMalformedKey(id: unknown): boolean {
    return this.model.uniqueIds().includes(this.model.getKeyName()) && !this.model.isValidUniqueId(id)
  }

  /**
   * A model by its key, or undefined; with an array of keys, the models found, as a collection (Laravel's find()). A
   * malformed unique id (HasUuids, HasUlids) finds nothing without a query, as route model binding does.
   */
  override find(ids: readonly unknown[]): Promise<EloquentCollection<M>>
  override find(id: unknown): Promise<M | undefined>
  override async find(id: unknown): Promise<M | undefined | EloquentCollection<M>> {
    if (Array.isArray(id)) return this.findMany(id)
    if (this.isMalformedKey(id)) return undefined
    return this.clone().whereKey(id).first()
  }

  async findMany(ids: readonly unknown[]): Promise<EloquentCollection<M>> {
    const keys = ids.filter((id) => !this.isMalformedKey(id))
    if (!keys.length) return this.model.newCollection<M>([])
    return this.clone().whereKey(keys).get()
  }

  /** find(), or ModelNotFoundError (a 404). With an array, every id must exist. */
  async findOrFail(ids: readonly unknown[]): Promise<EloquentCollection<M>>
  async findOrFail(id: unknown): Promise<M>
  async findOrFail(id: unknown): Promise<M | EloquentCollection<M>> {
    if (Array.isArray(id)) {
      const models = await this.findMany(id)
      if (models.count() !== new Set(id.map(String)).size) throw new ModelNotFoundError(this.model.constructor.name, id)
      return models
    }
    const model = await this.find(id)
    if (!model) throw new ModelNotFoundError(this.model.constructor.name, [id])
    return model
  }

  async findOr<R>(id: unknown, callback: () => R | Promise<R>): Promise<M | R> {
    return (await this.find(id)) ?? callback()
  }

  async firstOrFail(): Promise<M> {
    const model = await this.first()
    if (!model) throw new ModelNotFoundError(this.model.constructor.name)
    return model
  }

  async firstOr<R>(callback: () => R | Promise<R>): Promise<M | R> {
    return (await this.first()) ?? callback()
  }

  async firstWhere(column: Column<M> | Expression, operatorOrValue: unknown, value?: unknown): Promise<M | undefined> {
    const query = this.clone()
    return (value === undefined ? query.where(column, operatorOrValue) : query.where(column, String(operatorOrValue), value)).first()
  }

  // ---------------------------------------------------------------- creating and updating

  /** A new, unsaved model of this query's class (mass assignment rules apply). */
  newModelInstance(attributes: Row = {}): M {
    return this.model.newInstance(attributes) as M
  }

  make(attributes: Row = {}): M {
    return this.newModelInstance(attributes)
  }

  async create(attributes: Row = {}): Promise<M> {
    const model = this.newModelInstance(attributes)
    await model.save()
    return model
  }

  /** Creates without mass assignment protection. Never pass it request input. */
  async forceCreate(attributes: Row): Promise<M> {
    const model = this.newModelInstance().forceFill(attributes)
    await model.save()
    return model
  }

  /** The first match, or a new unsaved model with attributes + values. */
  async firstOrNew(attributes: Row, values: Row = {}): Promise<M> {
    return (await this.clone().where(attributes).first()) ?? this.newModelInstance({ ...attributes, ...values })
  }

  /** The first match, or a new saved model. A concurrent insert of the same unique key returns that row instead. */
  async firstOrCreate(attributes: Row, values: Row = {}): Promise<M> {
    return (await this.clone().where(attributes).first()) ?? this.createOrFirst(attributes, values)
  }

  /** Tries to create; on a unique constraint violation, returns the existing row (Laravel's createOrFirst()). */
  async createOrFirst(attributes: Row, values: Row = {}): Promise<M> {
    try {
      const connection = this.connection
      const create = () => this.create({ ...attributes, ...values })
      // A failed insert aborts a Postgres transaction, so run it in a savepoint when one is open.
      return connection.transactionLevel() > 0 ? await connection.transaction(create) : await create()
    } catch (error) {
      if (!isUniqueViolation(error)) throw error
      const existing = await this.clone().where(attributes).first()
      if (!existing) throw error
      return existing
    }
  }

  /** Updates the first match with values, or creates it. */
  async updateOrCreate(attributes: Row, values: Row = {}): Promise<M> {
    const model = await this.firstOrCreate(attributes, values)
    if (!model.wasRecentlyCreated) await model.fill(values).save()
    return model
  }

  /** Mass update (no model events); sets updated_at when the model uses timestamps. */
  override async update(values: Row): Promise<number> {
    return QueryBuilder.prototype.update.call(this.applyScopes(), this.addUpdatedAtColumn(values))
  }

  /** Mass delete (no model events). With soft deletes this sets deleted_at on the matching rows instead. */
  override async delete(): Promise<number> {
    if (this.model.usesSoftDeletes()) {
      return this.update({ [this.model.getDeletedAtColumn()]: formatDateTime(this.model.freshTimestamp()) })
    }
    return this.forceDelete()
  }

  /** Deletes the matching rows for real, even with soft deletes. */
  async forceDelete(): Promise<number> {
    return QueryBuilder.prototype.delete.call(this.applyScopes())
  }

  // ---------------------------------------------------------------- soft deletes

  /** Includes soft-deleted rows (withTrashed(false) is withoutTrashed()). */
  withTrashed(withTrashed = true): this {
    return withTrashed ? this.withoutGlobalScope(SoftDeletingScope) : this.withoutTrashed()
  }

  /** Excludes soft-deleted rows explicitly. */
  withoutTrashed(): this {
    return super.whereNull(this.model.getQualifiedDeletedAtColumn()).withoutGlobalScope(SoftDeletingScope)
  }

  /** Only soft-deleted rows. */
  onlyTrashed(): this {
    return super.whereNotNull(this.model.getQualifiedDeletedAtColumn()).withoutGlobalScope(SoftDeletingScope)
  }

  /** Restores every matching row (deleted_at = null), trashed or not. */
  async restore(): Promise<number> {
    return this.withTrashed().update({ [this.model.getDeletedAtColumn()]: null })
  }

  protected addUpdatedAtColumn(values: Row): Row {
    const column = this.model.getUpdatedAtColumn()
    if (!this.model.usesTimestamps() || !column || Object.hasOwn(values, column)) return values
    return { ...values, [column]: formatDateTime(this.model.freshTimestamp()) }
  }

  // ---------------------------------------------------------------- plumbing

  override toSql(): string {
    return QueryBuilder.prototype.toSql.call(this.applyScopes())
  }

  override getBindings(): unknown[] {
    return QueryBuilder.prototype.getBindings.call(this.applyScopes())
  }

  override clone(): Builder<M> {
    const copy = super.clone() as Builder<M>
    copy.scopes = new Map(this.scopes)
    copy.removedScopes = [...this.removedScopes]
    copy.eagerLoad = new Map(this.eagerLoad)
    copy.selectCasts = { ...this.selectCasts }
    return new Proxy(copy, handler as ProxyHandler<Builder<M>>)
  }

  /** Nested where groups get a builder of the same model (without global scopes), so local scopes work inside them. */
  override newQuery(): QueryBuilder<Row> {
    return this.model.newModelQuery() as unknown as QueryBuilder<Row>
  }

  /** chunk() and lazy() order by the primary key when the query has no order. */
  protected override enforceOrderBy(): void {
    if (!this.orders.length) this.orderBy(this.model.getQualifiedKeyName() as Column<M>, 'asc')
  }

  protected override defaultKeyName(): string {
    return this.model.getKeyName()
  }

  protected override defaultPerPage(): number {
    return this.model.getPerPage()
  }
}
