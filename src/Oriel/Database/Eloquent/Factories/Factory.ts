import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Row } from '@orieljs/contracts'
import { Collection } from '@orieljs/collections'
import { Str } from '@orieljs/support'
import { LogicError } from '../../errors'
import { formatDateTime } from '../../Query/values'
import type { EloquentCollection } from '../Collection'
import { Model } from '../Model'
import { BelongsTo } from '../Relations/BelongsTo'
import { BelongsToMany } from '../Relations/BelongsToMany'
import { HasOneOrMany } from '../Relations/HasOneOrMany'
import { MorphTo } from '../Relations/MorphTo'

declare const MANY: unique symbol
/** Type-level marker set by count(): make()/create() then return the model's Eloquent collection. */
export interface Many {
  readonly [MANY]: true
}
/** What make()/create() return: a model, or the model's Eloquent collection after count(), as Laravel's. */
export type FactoryResult<F, M extends Model> = F extends Many ? EloquentCollection<M> : M
/** What raw() returns: the attributes, or a list of them after count(). */
export type RawResult<F> = F extends Many ? Row[] : Row

/** Which model a state is being made for: its index in count() and the total. */
export interface StateContext {
  index: number
  count: number
}
export type State = Row | ((attributes: Row, context: StateContext) => Row)

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyFactory = Factory<any>

/**
 * What has() and for() need from a factory: its model, create(), createOne() and state(). A factory of any model,
 * counted or not, has them; Factory<any> itself would refuse a counted one, whose make(), create() and raw() return
 * lists.
 */
export interface RelatedFactory {
  readonly model: new () => Model
  create(attributes?: Row): Promise<unknown>
  createOne(attributes?: Row): Promise<Model>
  state(state: State): RelatedFactory
}

/**
 * A model's factory() typed as its own factory class (Laravel's `@use HasFactory<UserFactory>`): declare it in the
 * model, `declare static factory: HasFactory<UserFactory>` (with `import type`), and User.factory().unverified()
 * type-checks. The factory is still found at run time by name (database/factories/UserFactory.ts).
 */
export type HasFactory<F> = {
  (): F
  (count: number, state?: State): F & Many
} & (typeof Model)['factory']

interface HasRelationship {
  factory: RelatedFactory
  relationship: string
  pivot: Row
}

interface ForRelationship {
  parent: RelatedFactory | Model
  relationship: string
}

/**
 * The for() parents one make()/create()/createMany()/raw() call shares: resolved once for that call's models, made
 * again by the next call. An attributesFor() override passes it on to super.
 */
export type FactoryParents = Map<object, Model>

/** A for() parent's key, until the states and the overrides have had their say: resolved only if it survives them. */
class ParentKey {
  constructor(
    readonly relationship: ForRelationship,
    readonly read: (parent: Model) => unknown,
  ) {}
}

/** The builder state newInstance() copies and changes. */
interface FactoryState<M extends Model> {
  countValue: number | undefined
  states: State[]
  hasRelations: HasRelationship[]
  forRelations: ForRelationship[]
  afterMakingCallbacks: Array<(model: M) => unknown>
  afterCreatingCallbacks: Array<(model: M) => unknown>
}

const registry = new Map<typeof Model, new () => AnyFactory>()

/**
 * Laravel's model factories: `class UserFactory extends Factory<User> { model = User; definition() { … } }`,
 * then `await User.factory().count(3).create()`, `UserFactory.new().unverified().make()`.
 * Every builder method returns a new factory, so a base factory can be reused.
 */
export abstract class Factory<M extends Model = Model> {
  /** The model class this factory makes. */
  abstract model: new () => M

  /** The default attributes. Values may be factories (created for their key) or (attributes) => value functions. */
  abstract definition(): Row

  protected countValue: number | undefined
  protected states: State[] = []
  protected hasRelations: HasRelationship[] = []
  protected forRelations: ForRelationship[] = []
  protected afterMakingCallbacks: Array<(model: M) => unknown> = []
  protected afterCreatingCallbacks: Array<(model: M) => unknown> = []

  /** A new factory with the given state (Laravel's Factory::new()). */
  static new<F extends AnyFactory>(this: new () => F, state?: State): F {
    const factory = new this().configure() as F
    return state ? factory.state(state) : factory
  }

  /** Registers factory classes for Model.factory() (discoverFactories() does this for database/factories). */
  static register(...factories: Array<new () => AnyFactory>): void {
    for (const factory of factories) registry.set(new factory().model as unknown as typeof Model, factory)
  }

  /** The registered factory for a model class. */
  static forModel<M extends Model>(model: new () => M): Factory<M> {
    const factory = registry.get(model as unknown as typeof Model)
    if (!factory) {
      throw new LogicError(`No factory registered for [${model.name}]. Add database/factories/${model.name}Factory.ts (default export) or call Factory.register().`)
    }
    return new factory().configure() as unknown as Factory<M>
  }

  /** Hook for afterMaking()/afterCreating() registrations; runs in new(). */
  configure(): this {
    return this
  }

  /** How many models make()/create() produce; they then return a Collection. */
  count(count: number): this & Many {
    return this.newInstance({ countValue: count }) as this & Many
  }

  /** Overrides attributes: state({ admin: true }) or state((attributes) => ({ … })). */
  state(state: State): this {
    return this.newInstance({ states: [...this.states, state] })
  }

  /** Cycles through states per model: sequence({ role: 'admin' }, { role: 'user' }). */
  sequence(...states: State[]): this {
    return this.state((attributes, context) => {
      const state = states[context.index % states.length]!
      return typeof state === 'function' ? state(attributes, context) : state
    })
  }

  /** deleted_at = now, for soft-deleting models. */
  trashed(): this {
    return this.state((_attributes) => ({ [new this.model().getDeletedAtColumn()]: formatDateTime(new Date()) }))
  }

  /** Creates related models for each created model: has(Post.factory().count(3)) (relationship default: 'posts'). */
  has(factory: RelatedFactory, relationship?: string, pivot: Row = {}): this {
    const name = relationship ?? Str.camel(Str.plural(new factory.model().constructor.name))
    return this.newInstance({ hasRelations: [...this.hasRelations, { factory, relationship: name, pivot }] })
  }

  /**
   * Sets a belongsTo parent: for(User.factory()) or for(user) (relationship default: 'user'). A factory parent is made
   * once per make()/create() call, for all of its models, and again by the next call, so a factory kept in a variable
   * never points at a parent an earlier test rolled back.
   */
  for(parent: RelatedFactory | Model, relationship?: string): this {
    const cls = parent instanceof Model ? parent.constructor : new parent.model().constructor
    return this.newInstance({ forRelations: [...this.forRelations, { parent, relationship: relationship ?? Str.camel(cls.name) }] })
  }

  afterMaking(callback: (model: M) => unknown): this {
    return this.newInstance({ afterMakingCallbacks: [...this.afterMakingCallbacks, callback] })
  }

  afterCreating(callback: (model: M) => unknown): this {
    return this.newInstance({ afterCreatingCallbacks: [...this.afterCreatingCallbacks, callback] })
  }

  /** The attributes only, without a model (a Row, or a Row[] after count()). */
  async raw(attributes: Row = {}): Promise<RawResult<this>> {
    const rows: Row[] = []
    const parents: FactoryParents = new Map()
    for (let index = 0; index < (this.countValue ?? 1); index++) rows.push(await this.attributesFor(attributes, index, parents))
    return (this.countValue === undefined ? rows[0]! : rows) as RawResult<this>
  }

  /** Unsaved models (afterMaking callbacks run). */
  async make(attributes: Row = {}): Promise<FactoryResult<this, M>> {
    const models = await this.makeModels(attributes)
    return this.result(models)
  }

  /** Saved models, with their has() relations (afterCreating callbacks run). */
  async create(attributes: Row = {}): Promise<FactoryResult<this, M>> {
    return this.result(await this.createModels(attributes, new Map()))
  }

  async makeOne(attributes: Row = {}): Promise<M> {
    return (await this.newInstance({ countValue: undefined }).makeModels(attributes))[0]!
  }

  async createOne(attributes: Row = {}): Promise<M> {
    return (await this.newInstance({ countValue: undefined }).create(attributes)) as M
  }

  /** One model per record (or `count` models), in the model's Eloquent collection, sharing one set of for() parents. */
  async createMany(records: number | Row[]): Promise<EloquentCollection<M>> {
    const list = typeof records === 'number' ? Array.from({ length: records }, () => ({})) : records
    const one = this.newInstance({ countValue: undefined })
    const parents: FactoryParents = new Map()
    const created: M[] = []
    for (const record of list) created.push(...(await one.createModels(record, parents)))
    return this.collect(created)
  }

  /** Makes and saves the models, with their has() relations, then the afterCreating callbacks. */
  private async createModels(attributes: Row, parents: FactoryParents): Promise<M[]> {
    const models = await this.makeModels(attributes, parents)
    for (const model of models) {
      await model.save()
      await this.createChildren(model)
      for (const callback of this.afterCreatingCallbacks) await callback(model)
    }
    return models
  }

  /** The models in their own Eloquent collection (the model's newCollection()). */
  private collect(models: M[]): EloquentCollection<M> {
    return new this.model().newCollection(models)
  }

  protected newInstance(changes: Partial<FactoryState<M>>): this {
    const copy = Object.create(Object.getPrototypeOf(this) as object) as this
    Object.assign(copy, this, changes)
    return copy
  }

  protected async makeModels(attributes: Row, parents: FactoryParents = new Map()): Promise<M[]> {
    const models: M[] = []
    for (let index = 0; index < (this.countValue ?? 1); index++) {
      const model = new this.model().forceFill(await this.attributesFor(attributes, index, parents))
      for (const callback of this.afterMakingCallbacks) await callback(model)
      models.push(model)
    }
    return models
  }

  /**
   * definition() + for() parents' keys + states + overrides, as Laravel's getRawAttributes(): a state or an override
   * that sets a parent's key wins, and that parent is then never made. The parents' keys still standing are resolved
   * (once per `parents`), then factory and function values are expanded, so a function sees the parent's key.
   */
  protected async attributesFor(overrides: Row, index: number, parents: FactoryParents = new Map()): Promise<Row> {
    const context: StateContext = { index, count: this.countValue ?? 1 }
    let attributes: Row = { ...this.definition(), ...this.parentKeys() }
    for (const state of this.states) attributes = { ...attributes, ...(typeof state === 'function' ? state(attributes, context) : state) }
    attributes = { ...attributes, ...overrides }
    for (const [key, value] of Object.entries(attributes)) {
      if (value instanceof ParentKey) attributes[key] = value.read(await this.resolveParent(value.relationship, parents))
    }
    const expanded: Row = {}
    for (const [key, value] of Object.entries(attributes)) {
      if (value instanceof Factory) expanded[key] = (await value.createOne()).getKey()
      else if (value instanceof Model) expanded[key] = value.getKey()
      else if (typeof value === 'function') expanded[key] = (value as (attributes: Row) => unknown)(attributes)
      else expanded[key] = value
    }
    return expanded
  }

  /** Each for() parent's key as a ParentKey, and a morphTo's type column from the parent's class (nothing made). */
  private parentKeys(): Row {
    const keys: Row = {}
    for (const relationship of this.forRelations) {
      const relation = this.relationOn(new this.model(), relationship.relationship)
      if (relation instanceof MorphTo) {
        const { parent } = relationship
        keys[relation.getForeignKeyName()] = new ParentKey(relationship, (resolved) => resolved.getKey())
        keys[relation.getMorphType()] = parent instanceof Model ? parent.getMorphClass() : new parent.model().getMorphClass()
      } else if (relation instanceof BelongsTo) {
        const ownerKey = relation.getOwnerKeyName()
        keys[relation.getForeignKeyName()] = new ParentKey(relationship, (resolved) => resolved.getAttribute(ownerKey))
      } else {
        throw new LogicError(`for() needs a belongsTo or morphTo relation; [${relationship.relationship}] is neither.`)
      }
    }
    return keys
  }

  /** The parent itself, or the one its factory made for this call (made once per `parents`). */
  private async resolveParent(relationship: ForRelationship, parents: FactoryParents): Promise<Model> {
    let resolved = parents.get(relationship)
    if (resolved === undefined) {
      resolved = relationship.parent instanceof Model ? relationship.parent : await relationship.parent.createOne()
      parents.set(relationship, resolved)
    }
    return resolved
  }

  private async createChildren(model: M): Promise<void> {
    for (const { factory, relationship, pivot } of this.hasRelations) {
      const relation = this.relationOn(model, relationship)
      if (relation instanceof BelongsToMany) {
        const related = await factory.create()
        await relation.attach(related instanceof Collection ? related.all() : (related as Model), pivot)
      } else if (relation instanceof HasOneOrMany) {
        const foreign: Row = { [relation.getForeignKeyName()]: relation.getParentKey() }
        if (relation.morph) foreign[relation.getMorphType()!] = relation.getMorphClass()
        await factory.state(foreign).create()
      } else {
        throw new LogicError(`has() needs a hasOne, hasMany, morphMany or belongsToMany relation; [${relationship}] is none of them.`)
      }
    }
  }

  private relationOn(model: Model, relationship: string) {
    return model.getRelationInstance(relationship)
  }

  private result(models: M[]): FactoryResult<this, M> {
    return (this.countValue === undefined ? models[0] : this.collect(models)) as FactoryResult<this, M>
  }
}

/** Imports every factory file in a directory and registers its exported Factory classes. */
export async function discoverFactories(path: string): Promise<void> {
  if (!existsSync(path)) return
  for (const file of readdirSync(path).sort()) {
    if (!/\.(ts|js|mts|mjs)$/.test(file) || /\.d\.[mc]?ts$/.test(file)) continue
    const module = (await import(pathToFileURL(join(path, file)).href)) as Record<string, unknown>
    for (const exported of Object.values(module)) {
      if (typeof exported === 'function' && exported.prototype instanceof Factory) {
        Factory.register(exported as unknown as new () => AnyFactory)
      }
    }
  }
}
