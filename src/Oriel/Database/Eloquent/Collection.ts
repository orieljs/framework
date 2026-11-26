import { Collection, type Operator } from '@orieljs/collections'
import { LogicError, ModelNotFoundError } from '../errors'
import type { Expression } from '../Query/Expression'
import type { Builder, EagerLoadSpec } from './Builder'
import type { Model } from './Model'
import type { Aggregates, AggregateSpecs, Column, EagerLoads, LoadedTree, LooseSpec, ModelKey, UntypedModel, WithLoaded } from './types'

/** Laravel's getDictionaryKey(): keys compare as text, so 1 and '1' are the same model. */
const dictionaryKey = (key: unknown): string => String(key)

const isModel = (value: unknown): value is Model =>
  typeof value === 'object' && value !== null && typeof (value as Partial<Model>).getKey === 'function' &&
  typeof (value as Partial<Model>).relationLoaded === 'function'

/**
 * One model per key, in the models' order: a key keeps its first position and its last instance, as a PHP array
 * keyed by the model keys does (a plain object would list integer-like keys first, in ascending order).
 */
function uniqueByKey<M extends Model>(models: readonly M[]): M[] {
  return [...new Map(models.map((model) => [dictionaryKey(model.getKey()), model])).values()]
}

/** The models a loaded relation holds: a collection's models, a model, or none. */
function relatedModels(value: unknown): Model[] {
  if (value instanceof Collection) return (value.all() as unknown[]).filter(isModel)
  return isModel(value) ? [value] : []
}

/**
 * Laravel's Eloquent collection: what every query, relation and eager load of models returns. It is a support
 * Collection (methods that keep the items keep this class; map() and the other type-changing methods return a plain
 * Collection) with the model-aware methods: find() by key, load() and loadCount() for every model at once, fresh(),
 * modelKeys(), toQuery(), and diff()/intersect()/unique()/only()/except()/merge() that compare models by key.
 */
export class EloquentCollection<M extends Model = Model> extends Collection<M> {
  /** The model with this key (or this model's key), else the default; with several keys, those models. */
  find(key: readonly unknown[] | Collection<unknown>): this
  find(key: ModelKey | Model | null | undefined): M | undefined
  find<D>(key: ModelKey | Model | null | undefined, defaultValue: D): M | D
  /** A key typed `unknown` may be a list at run time: a model or this collection's kind. */
  find(key: unknown): M | this | undefined
  find<D>(key: unknown, defaultValue: D): M | this | D
  find(key: unknown, defaultValue?: unknown): unknown {
    const value = isModel(key) ? key.getKey() : key instanceof Collection ? key.all() : key
    if (Array.isArray(value)) {
      const wanted = new Set(value.map(dictionaryKey))
      return this.filter((model) => wanted.has(dictionaryKey(model.getKey())))
    }
    return this.first((model) => dictionaryKey(model.getKey()) === dictionaryKey(value), defaultValue)
  }

  /** find(), or ModelNotFoundError naming the missing keys. */
  findOrFail(keys: readonly unknown[] | Collection<unknown>): this
  findOrFail(key: ModelKey | Model | null | undefined): M
  findOrFail(key: unknown): M | this
  findOrFail(key: unknown): M | this {
    const value = key instanceof Collection ? key.all() : key
    if (Array.isArray(value)) {
      const found = this.find(value)
      const keys = [...new Map(value.map((id) => [dictionaryKey(id), id])).values()]
      if (found.count() === keys.length) return found
      const present = new Set(found.modelKeys().map(dictionaryKey))
      throw new ModelNotFoundError(this.first()?.constructor.name ?? 'Model', keys.filter((id) => !present.has(dictionaryKey(id))))
    }
    const model = this.find(value)
    if (model !== undefined) return model
    throw new ModelNotFoundError(this.first()?.constructor.name ?? 'Model', [isModel(value) ? value.getKey() : value])
  }

  /** The primary keys, in order. */
  modelKeys(): unknown[] {
    return this.items.map((model) => model.getKey())
  }

  /** The models keyed by their primary key (as text). */
  getDictionary(items: Iterable<M> = this.items): Record<string, M> {
    const dictionary: Record<string, M> = {}
    for (const model of items) dictionary[dictionaryKey(model.getKey())] = model
    return dictionary
  }

  /** The same models in a plain Collection. */
  toBase(): Collection<M> {
    return new Collection(this.items)
  }

  /** Whether a model with this key (or this model) is in the collection; the other forms are Collection's. */
  override contains(key: keyof M & string, value: unknown): boolean
  override contains(key: (keyof M & string) | ((item: M) => unknown), operator: Operator, value: unknown): boolean
  override contains(callback: (item: M) => boolean): boolean
  override contains(value: unknown): boolean
  override contains(...args: unknown[]): boolean {
    if (args.length > 1 || typeof args[0] === 'function') return Reflect.apply(Collection.prototype.contains, this, args) as boolean
    const [key] = args
    if (isModel(key)) return this.items.some((model) => model.is(key))
    return this.items.some((model) => dictionaryKey(model.getKey()) === dictionaryKey(key))
  }

  /** Collection's containsStrict(): a model matches only itself (no key matching). */
  override containsStrict(key: keyof M & string, value: unknown): boolean
  override containsStrict(callback: (item: M) => boolean): boolean
  override containsStrict(value: unknown): boolean
  override containsStrict(...args: unknown[]): boolean {
    return Reflect.apply(Collection.prototype.contains, this, args) as boolean
  }

  /** Collection's doesntContainStrict(): a model matches only itself (no key matching). */
  override doesntContainStrict(key: keyof M & string, value: unknown): boolean
  override doesntContainStrict(callback: (item: M) => boolean): boolean
  override doesntContainStrict(value: unknown): boolean
  override doesntContainStrict(...args: unknown[]): boolean {
    return !(Reflect.apply(Collection.prototype.contains, this, args) as boolean)
  }

  /** Eager loads relations onto every model, one query per relation: await posts.load('author', 'comments.author'). */
  load<const S extends readonly LooseSpec[]>(...relations: EagerLoads<M, S>): Promise<EloquentCollection<WithLoaded<M, LoadedTree<S>>> & this>
  load(this: EloquentCollection<UntypedModel>, ...relations: LooseSpec[]): Promise<this>
  async load(...relations: LooseSpec[]): Promise<this> {
    const first = this.first()
    if (!first || !relations.length) return this as never
    await first.newQueryWithoutRelationships().with(...(relations as readonly LooseSpec[] as never[])).eagerLoadRelations(this.items)
    return this as never
  }

  /** Loads only the relations that aren't loaded yet; nested paths are followed into the loaded relations. */
  loadMissing<const S extends readonly string[]>(...relations: EagerLoads<M, S>): Promise<EloquentCollection<WithLoaded<M, LoadedTree<S>>> & this>
  loadMissing(this: EloquentCollection<UntypedModel>, ...relations: string[]): Promise<this>
  async loadMissing(...relations: string[]): Promise<this> {
    await loadMissingOn(this.items, [...(relations as readonly string[])])
    return this as never
  }

  /** Adds <relation>_count attributes to every model with one query: await posts.loadCount('comments'). */
  loadCount<const S extends readonly LooseSpec[]>(...relations: Aggregates<M, S>): Promise<this>
  loadCount(this: EloquentCollection<UntypedModel>, ...relations: LooseSpec[]): Promise<this>
  loadCount(...relations: LooseSpec[]): Promise<this> {
    return this.loadAggregate(relations as never, '*', 'count')
  }

  /**
   * Laravel's loadAggregate(): withAggregate() for models already loaded, with one query for the whole collection.
   * The values become clean attributes (with their casts: loadExists() gives booleans).
   */
  loadAggregate<const S extends LooseSpec | readonly LooseSpec[]>(relations: AggregateSpecs<M, S>, column: string | Expression, fn?: string): Promise<this>
  loadAggregate(this: EloquentCollection<UntypedModel>, relations: LooseSpec | readonly LooseSpec[], column: string | Expression, fn?: string): Promise<this>
  async loadAggregate(relations: LooseSpec | readonly LooseSpec[], column: string | Expression, fn?: string): Promise<this> {
    const first = this.first()
    if (!first || ![relations].flat().length) return this
    const keyName = first.getKeyName()
    const rows = await first.newModelQuery().whereKey(this.modelKeys()).select(keyName as Column<M>).withAggregate(relations, column, fn).get()
    const byKey = new Map(rows.all().map((row) => [dictionaryKey(row.getKey()), row]))
    for (const model of this.items) {
      const row = byKey.get(dictionaryKey(model.getKey()))
      if (!row) continue
      const values = Object.fromEntries(Object.entries(row.getAttributes()).filter(([name]) => name !== keyName))
      const casts = Object.fromEntries(Object.entries(row.getCasts()).filter(([name]) => Object.hasOwn(values, name)))
      model.forceFill(values).syncOriginalAttributes(...Object.keys(values)).mergeCasts(casts)
    }
    return this
  }

  /** Adds <relation>_sum_<column> to every model: await users.loadSum('orders', 'price'). */
  loadSum<const S extends LooseSpec | readonly LooseSpec[]>(relations: AggregateSpecs<M, S>, column: string | Expression): Promise<this>
  loadSum(this: EloquentCollection<UntypedModel>, relations: LooseSpec | readonly LooseSpec[], column: string | Expression): Promise<this>
  loadSum(relations: LooseSpec | readonly LooseSpec[], column: string | Expression): Promise<this> {
    return this.loadAggregate(relations as never, column, 'sum')
  }

  loadAvg<const S extends LooseSpec | readonly LooseSpec[]>(relations: AggregateSpecs<M, S>, column: string | Expression): Promise<this>
  loadAvg(this: EloquentCollection<UntypedModel>, relations: LooseSpec | readonly LooseSpec[], column: string | Expression): Promise<this>
  loadAvg(relations: LooseSpec | readonly LooseSpec[], column: string | Expression): Promise<this> {
    return this.loadAggregate(relations as never, column, 'avg')
  }

  loadMin<const S extends LooseSpec | readonly LooseSpec[]>(relations: AggregateSpecs<M, S>, column: string | Expression): Promise<this>
  loadMin(this: EloquentCollection<UntypedModel>, relations: LooseSpec | readonly LooseSpec[], column: string | Expression): Promise<this>
  loadMin(relations: LooseSpec | readonly LooseSpec[], column: string | Expression): Promise<this> {
    return this.loadAggregate(relations as never, column, 'min')
  }

  loadMax<const S extends LooseSpec | readonly LooseSpec[]>(relations: AggregateSpecs<M, S>, column: string | Expression): Promise<this>
  loadMax(this: EloquentCollection<UntypedModel>, relations: LooseSpec | readonly LooseSpec[], column: string | Expression): Promise<this>
  loadMax(relations: LooseSpec | readonly LooseSpec[], column: string | Expression): Promise<this> {
    return this.loadAggregate(relations as never, column, 'max')
  }

  /** Adds a boolean <relation>_exists to every model. */
  loadExists<const S extends readonly LooseSpec[]>(...relations: Aggregates<M, S>): Promise<this>
  loadExists(this: EloquentCollection<UntypedModel>, ...relations: LooseSpec[]): Promise<this>
  loadExists(...relations: LooseSpec[]): Promise<this> {
    return this.loadAggregate(relations as never, '*', 'exists')
  }

  /** The models as they are in the database now (without global scopes), with relations loaded; deleted ones drop out. */
  async fresh(...relations: EagerLoadSpec[]): Promise<this> {
    const first = this.first()
    if (!first) return this.newInstance()
    const fresh = this.getDictionary(await first.newQueryWithoutScopes().with(...relations).whereKey(this.modelKeys()).get())
    const models: M[] = []
    for (const model of this.items) {
      const found = model.exists ? fresh[dictionaryKey(model.getKey())] : undefined
      if (found) models.push(found)
    }
    return this.newInstance(models)
  }

  /** The models whose keys aren't in the given models. */
  override diff(items: Iterable<M>): this {
    const other = this.getDictionary(items)
    return this.filter((model) => !Object.hasOwn(other, dictionaryKey(model.getKey())))
  }

  /** The models whose keys are also in the given models. */
  override intersect(items: Iterable<M>): this {
    const other = this.getDictionary(items)
    return this.filter((model) => Object.hasOwn(other, dictionaryKey(model.getKey())))
  }

  /** One model per key (the last instance, at the first one's place); with a key or callback, Collection's unique(). */
  override unique(key?: (keyof M & string) | ((item: M) => unknown)): this {
    if (key !== undefined) return super.unique(key)
    return this.newInstance(uniqueByKey(this.items))
  }

  /** The models with these keys, in the collection's order. */
  override only(...keys: unknown[]): this {
    const wanted = new Set(keys.flat().map(dictionaryKey))
    return this.newInstance(uniqueByKey(this.items).filter((model) => wanted.has(dictionaryKey(model.getKey()))))
  }

  /** The models without these keys, in the collection's order. */
  override except(...keys: unknown[]): this {
    const unwanted = new Set(keys.flat().map(dictionaryKey))
    return this.newInstance(uniqueByKey(this.items).filter((model) => !unwanted.has(dictionaryKey(model.getKey()))))
  }

  /** Adds the given models, replacing the ones with the same key. */
  override merge(items: Iterable<M>): this {
    const dictionary = new Map(this.items.map((model) => [dictionaryKey(model.getKey()), model]))
    for (const model of items) dictionary.set(dictionaryKey(model.getKey()), model)
    return this.newInstance(dictionary.values())
  }

  makeHidden(...attributes: Array<string | string[]>): this {
    for (const model of this.items) model.makeHidden(...attributes)
    return this
  }

  makeVisible(...attributes: Array<string | string[]>): this {
    for (const model of this.items) model.makeVisible(...attributes)
    return this
  }

  setVisible(visible: string[]): this {
    for (const model of this.items) model.setVisible(visible)
    return this
  }

  setHidden(hidden: string[]): this {
    for (const model of this.items) model.setHidden(hidden)
    return this
  }

  append(...attributes: Array<string | string[]>): this {
    for (const model of this.items) model.append(...attributes)
    return this
  }

  /** A query of exactly these models (where key in …), for mass updates: await posts.toQuery().update({ … }). */
  toQuery(): Builder<M> {
    const first = this.first()
    if (!first) throw new LogicError('Unable to create query for empty collection.')
    if (this.items.some((model) => model.constructor !== first.constructor)) {
      throw new LogicError('Unable to create query for collection with mixed types.')
    }
    return first.newModelQuery().whereKey(this.modelKeys())
  }
}

/** loadMissing() for some models: loads each path's first relation where it is missing, then follows the rest. */
async function loadMissingOn(models: Model[], paths: string[]): Promise<void> {
  for (const path of paths) {
    const [head = '', ...rest] = path.split('.')
    const missing = models.filter((model) => !model.relationLoaded(head))
    if (missing.length) await missing[0]!.newQueryWithoutRelationships().with(path).eagerLoadRelations(missing)
    if (!rest.length) continue
    const related = models.flatMap((model) => relatedModels(model.getRelations()[head]))
    if (related.length) await loadMissingOn(related, [rest.join('.')])
  }
}
