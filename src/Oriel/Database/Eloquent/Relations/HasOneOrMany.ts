import type { Row } from '@orieljs/contracts'
import type { ColumnRef } from '../../Query/Builder'
import type { Builder } from '../Builder'
import type { Model } from '../Model'
import type { Column } from '../types'
import { Relation } from './Relation'

/** For morphOne/morphMany: the qualified type column and the parent's morph class stored in it. */
export interface MorphConstraint {
  type: string
  value: string
}

/**
 * The shared half of hasOne, hasMany, morphOne and morphMany: the related table holds the foreign key (and, for
 * the morph relations, the parent's type).
 */
export abstract class HasOneOrMany<R extends Model, P extends Model, Result> extends Relation<R, P, Result> {
  /**
   * @param foreignKey the qualified foreign key on the related table ('comments.post_id')
   * @param localKey the key on the parent it points at ('id')
   * @param morph the type column and value, for morphOne/morphMany
   */
  constructor(
    related: R,
    parent: P,
    readonly foreignKey: string,
    readonly localKey: string,
    readonly morph?: MorphConstraint,
  ) {
    super(related, parent)
    this.init()
  }

  /** 'post_id' */
  getForeignKeyName(): string {
    return this.foreignKey.slice(this.foreignKey.lastIndexOf('.') + 1)
  }

  getQualifiedForeignKeyName(): string {
    return this.foreignKey
  }

  getParentKey(): unknown {
    return this.parent.getAttribute(this.localKey)
  }

  getQualifiedParentKeyName(): string {
    return this.parent.qualifyColumn(this.localKey)
  }

  /** 'commentable_type' for a morph relation. */
  getMorphType(): string | undefined {
    return this.morph?.type.slice(this.morph.type.lastIndexOf('.') + 1)
  }

  /** The parent's value in the type column, for a morph relation. */
  getMorphClass(): string | undefined {
    return this.morph?.value
  }

  addConstraints(): void {
    this.where(this.foreignKey as Column<R>, '=', this.getParentKey())
    this.whereNotNull(this.foreignKey as Column<R>)
    if (this.morph) this.where(this.morph.type as Column<R>, '=', this.morph.value)
  }

  addEagerConstraints(models: P[]): void {
    this.whereIn(this.foreignKey as Column<R>, this.keysOf(models, this.localKey))
    if (this.morph) this.where(this.morph.type as Column<R>, '=', this.morph.value)
  }

  /** Related models grouped by their foreign key, as strings: bigint and integer keys compare equal. */
  protected buildDictionary(results: R[]): Map<string, R[]> {
    const dictionary = new Map<string, R[]>()
    const key = this.getForeignKeyName()
    for (const result of results) {
      const value = String(result.getAttribute(key))
      const group = dictionary.get(value)
      if (group) group.push(result)
      else dictionary.set(value, [result])
    }
    return dictionary
  }

  /** New related models get the parent's key (and type): post.comments().create({ body }) sets post_id. */
  override newModelInstance(attributes: Row = {}): R {
    return this.setForeignAttributes(super.newModelInstance(attributes))
  }

  /** Sets the foreign key (and type) on an existing model and saves it. */
  async save(model: R): Promise<R> {
    await this.setForeignAttributes(model).save()
    return model
  }

  protected setForeignAttributes(model: R): R {
    model.setAttribute(this.getForeignKeyName(), this.getParentKey())
    if (this.morph) model.setAttribute(this.getMorphType()!, this.morph.value)
    return model
  }

  async saveMany(models: Iterable<R>): Promise<R[]> {
    const saved: R[] = []
    for (const model of models) saved.push(await this.save(model))
    return saved
  }

  async createMany(records: Row[]): Promise<R[]> {
    const created: R[] = []
    for (const record of records) created.push(await this.create(record))
    return created
  }

  getRelationExistenceQuery(query: Builder<R>, _parentQuery: Builder<P>, columns: ColumnRef[] = ['*']): Builder<R> {
    query.select(...(columns as Array<Column<R>>)).whereColumn(this.getQualifiedParentKeyName(), '=', this.foreignKey)
    if (this.morph) query.where(this.morph.type as Column<R>, '=', this.morph.value)
    return query
  }
}
