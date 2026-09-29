import { Collection } from '@orieljs/collections'
import { LogicError } from '../../errors'
import type { Builder } from '../Builder'
import type { Model } from '../Model'
import { BelongsTo } from './BelongsTo'
import { resolveMorphClass } from './morphMap'

/**
 * comment.commentable() → morphTo('commentable'): the parent's class comes from commentable_type (a morph map alias
 * or a class name) and its key from commentable_id. Eager loading runs one query per distinct type.
 */
export class MorphTo<R extends Model = Model, P extends Model = Model> extends BelongsTo<R, P> {
  /** Parents grouped by type, then by id, while eager loading. */
  private dictionary = new Map<string, Map<string, P[]>>()
  /** The stored type each eager result was loaded for (an alias or a class name), for match(). */
  private resultTypes = new WeakMap<Model, string>()

  /**
   * @param related an instance of the current type's class (the child's own class when the type is empty)
   * @param morphType the type column on the child ('commentable_type')
   * @param ownerKey the key on the parent (default: each class's primary key)
   */
  constructor(related: R, child: P, foreignKey: string, readonly morphTypeColumn: string, readonly ownerKeyOverride: string | undefined, relationName: string) {
    super(related, child, foreignKey, ownerKeyOverride ?? related.getKeyName(), relationName)
    // Without a type, `related` is only the child's own class standing in for the real ones: its default with and
    // withCount belong to the child, not to the parents getEager() loads (each type's query adds its own defaults).
    if (!child.getAttribute(morphTypeColumn)) {
      this.eagerLoad.clear()
      this.columns = []
    }
  }

  getMorphType(): string {
    return this.morphTypeColumn
  }

  override addConstraints(): void {
    if (this.parent.getAttribute(this.morphTypeColumn)) super.addConstraints()
  }

  override async getResults(): Promise<R | null> {
    if (!this.parent.getAttribute(this.morphTypeColumn)) return null
    return super.getResults()
  }

  /** Groups the children by type and id; the queries run in getEager(). */
  override addEagerConstraints(models: P[]): void {
    this.dictionary = new Map()
    for (const model of models) {
      const type = model.getAttribute(this.morphTypeColumn)
      const id = model.getAttribute(this.foreignKey)
      if (!type || id === null || id === undefined) continue
      const byId = this.dictionary.get(String(type)) ?? new Map<string, P[]>()
      const group = byId.get(String(id))
      if (group) group.push(model)
      else byId.set(String(id), [model])
      this.dictionary.set(String(type), byId)
    }
  }

  /** One query per type, with this relation's constraints and nested eager loads. */
  override async getEager(): Promise<Collection<R>> {
    const results: R[] = []
    for (const [type, byId] of this.dictionary) {
      const cls = resolveMorphClass(type)
      const instance = cls.prototypeInstance()
      const ownerKey = this.ownerKeyOverride ?? instance.getKeyName()
      const query = cls.query()
      for (const [name, constraint] of this.getEagerLoads()) query.with(constraint ? { [name]: constraint } : name)
      query.wheres.push(...this.wheres)
      const ids = [...byId.values()].map((models) => models[0]!.getAttribute(this.foreignKey))
      for (const result of (await query.whereIn(instance.qualifyColumn(ownerKey), ids).get()).all() as unknown as R[]) {
        this.resultTypes.set(result, type)
        results.push(result)
      }
    }
    return new Collection(results)
  }

  override match(models: P[], results: R[], relation: string): P[] {
    for (const result of results) {
      const byId = this.dictionary.get(this.resultTypes.get(result) ?? result.getMorphClass())
      const ownerKey = this.ownerKeyOverride ?? result.getKeyName()
      for (const model of byId?.get(String(result.getAttribute(ownerKey))) ?? []) model.setRelation(relation, result)
    }
    return models
  }

  /** Points the child at `model`: sets the id and the type columns and the loaded relation. */
  override associate(model: R | null): P {
    this.parent.setAttribute(this.foreignKey, model === null ? null : model.getAttribute(this.ownerKeyOverride ?? model.getKeyName()))
    this.parent.setAttribute(this.morphTypeColumn, model === null ? null : model.getMorphClass())
    this.parent.setRelation(this.relationName ?? this.morphTypeColumn.replace(/_type$/, ''), model)
    return this.parent
  }

  override getRelationExistenceQuery(): Builder<R> {
    throw new LogicError('has()/whereHas() on a morphTo relation needs the possible types, which Oriel v1 does not support.')
  }
}
