import type { Row } from '@orieljs/contracts'
import type { ColumnRef } from '../../Query/Builder'
import { Builder } from '../Builder'
import type { EloquentCollection } from '../Collection'
import type { Model } from '../Model'
import type { Column } from '../types'
import { Relation } from './Relation'

const THROUGH_KEY = 'laravel_through_key'

/**
 * Related rows reached through an intermediate model: country.posts() → hasManyThrough(Post, User):
 * posts join users on users.id = posts.user_id where users.country_id = countries.id.
 */
export class HasManyThrough<R extends Model, P extends Model = Model, T extends Model = Model> extends Relation<R, P, EloquentCollection<R>> {
  /** The through key of each loaded model (kept off its attributes, so it never reaches toJSON()). */
  private readonly throughKeys = new WeakMap<Model, unknown>()

  /**
   * @param firstKey on the through table, pointing at the far parent ('users.country_id')
   * @param secondKey on the related table, pointing at the through model ('posts.user_id')
   * @param localKey on the far parent ('countries.id')
   * @param secondLocalKey on the through model ('users.id')
   */
  constructor(
    related: R,
    farParent: P,
    readonly throughParent: T,
    readonly firstKey: string,
    readonly secondKey: string,
    readonly localKey: string,
    readonly secondLocalKey: string,
  ) {
    super(related, farParent)
    this.join(this.throughParent.getTable(), this.getQualifiedParentKeyName(), '=', this.getQualifiedForeignKeyName())
    if (this.throughParent.usesSoftDeletes()) {
      this.withGlobalScope('SoftDeletableHasManyThrough', (query) => query.whereNull(this.throughParent.getQualifiedDeletedAtColumn()))
    }
    this.init()
  }

  /** users.country_id */
  getQualifiedFirstKeyName(): string {
    return this.throughParent.qualifyColumn(this.firstKey)
  }

  /** posts.user_id */
  getQualifiedForeignKeyName(): string {
    return this.model.qualifyColumn(this.secondKey)
  }

  /** users.id */
  getQualifiedParentKeyName(): string {
    return this.throughParent.qualifyColumn(this.secondLocalKey)
  }

  /** countries.id */
  getQualifiedLocalKeyName(): string {
    return this.parent.qualifyColumn(this.localKey)
  }

  addConstraints(): void {
    this.where(this.getQualifiedFirstKeyName() as Column<R>, '=', this.parent.getAttribute(this.localKey))
  }

  addEagerConstraints(models: P[]): void {
    this.whereIn(this.getQualifiedFirstKeyName() as Column<R>, this.keysOf(models, this.localKey))
  }

  /** Selects the related columns plus the through key, then moves the key off the attributes. */
  override async runSelect(): Promise<R[]> {
    const query = this.clone() as this
    if (!query.columns.length) query.columns = [`${this.model.getTable()}.*`]
    query.columns.push(`${this.getQualifiedFirstKeyName()} as ${THROUGH_KEY}`)
    const models = (await Builder.prototype.runSelect.call(query)) as R[]
    for (const model of models) {
      const { [THROUGH_KEY]: key, ...attributes } = model.getAttributes() as Row
      this.throughKeys.set(model, key)
      model.setRawAttributes(attributes, true)
    }
    return models
  }

  async getResults(): Promise<EloquentCollection<R>> {
    const key = this.parent.getAttribute(this.localKey)
    return key === null || key === undefined ? this.getRelated().newCollection<R>() : this.get()
  }

  override async getEager(): Promise<EloquentCollection<R>> {
    return this.get()
  }

  initRelation(models: P[], relation: string): P[] {
    for (const model of models) model.setRelation(relation, this.getRelated().newCollection<R>())
    return models
  }

  match(models: P[], results: R[], relation: string): P[] {
    const dictionary = new Map<string, R[]>()
    for (const result of results) {
      const key = String(this.throughKeys.get(result))
      const group = dictionary.get(key)
      if (group) group.push(result)
      else dictionary.set(key, [result])
    }
    for (const model of models) model.setRelation(relation, this.getRelated().newCollection(dictionary.get(String(model.getAttribute(this.localKey))) ?? []))
    return models
  }

  getRelationExistenceQuery(query: Builder<R>, _parentQuery: Builder<P>, columns: ColumnRef[] = ['*']): Builder<R> {
    query
      .select(...(columns as Array<Column<R>>))
      .join(this.throughParent.getTable(), this.getQualifiedParentKeyName(), '=', this.getQualifiedForeignKeyName())
      .whereColumn(this.getQualifiedLocalKeyName(), '=', this.getQualifiedFirstKeyName())
    if (this.throughParent.usesSoftDeletes()) query.whereNull(this.throughParent.getQualifiedDeletedAtColumn() as Column<R>)
    return query
  }
}
