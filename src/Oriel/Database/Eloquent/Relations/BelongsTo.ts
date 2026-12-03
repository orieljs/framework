import { Str } from '@orieljs/support'
import type { ColumnRef } from '../../Query/Builder'
import type { Builder } from '../Builder'
import type { Model } from '../Model'
import type { Column } from '../types'
import { Relation } from './Relation'

/** post.author(): this model (the child) holds the related model's key. */
export class BelongsTo<R extends Model, P extends Model = Model> extends Relation<R, P, R | null> {
  /**
   * @param foreignKey the column on the child ('user_id')
   * @param ownerKey the key on the related model it points at ('id')
   */
  constructor(
    related: R,
    child: P,
    readonly foreignKey: string,
    readonly ownerKey: string,
    relationName?: string,
  ) {
    super(related, child)
    this.relationName = relationName
    this.init()
  }

  getChild(): P {
    return this.parent
  }

  getForeignKeyName(): string {
    return this.foreignKey
  }

  getQualifiedForeignKeyName(): string {
    return this.parent.qualifyColumn(this.foreignKey)
  }

  getOwnerKeyName(): string {
    return this.ownerKey
  }

  getQualifiedOwnerKeyName(): string {
    return this.model.qualifyColumn(this.ownerKey)
  }

  addConstraints(): void {
    this.where(this.getQualifiedOwnerKeyName() as Column<R>, '=', this.parent.getAttribute(this.foreignKey))
  }

  addEagerConstraints(models: P[]): void {
    this.whereIn(this.getQualifiedOwnerKeyName() as Column<R>, this.keysOf(models, this.foreignKey))
  }

  async getResults(): Promise<R | null> {
    const key = this.parent.getAttribute(this.foreignKey)
    if (key === null || key === undefined) return null
    return (await this.first()) ?? null
  }

  initRelation(models: P[], relation: string): P[] {
    for (const model of models) model.setRelation(relation, null)
    return models
  }

  match(models: P[], results: R[], relation: string): P[] {
    const owners = new Map(results.map((result) => [String(result.getAttribute(this.ownerKey)), result]))
    for (const model of models) model.setRelation(relation, owners.get(String(model.getAttribute(this.foreignKey))) ?? null)
    return models
  }

  /** Points the child at `model` (sets the foreign key and the loaded relation). Save the child afterwards. */
  associate(model: R | null): P {
    this.parent.setAttribute(this.foreignKey, model === null ? null : model.getAttribute(this.ownerKey))
    this.parent.setRelation(this.relationKey(), model)
    return this.parent
  }

  /** Clears the foreign key. Save the child afterwards. */
  dissociate(): P {
    return this.associate(null)
  }

  getRelationExistenceQuery(query: Builder<R>, _parentQuery: Builder<P>, columns: ColumnRef[] = ['*']): Builder<R> {
    this.aliasSelfTable(query)
    return query.select(...(columns as Array<Column<R>>)).whereColumn(this.getQualifiedForeignKeyName(), '=', this.getQualifiedOwnerKeyName())
  }

  /** The loaded-relation name: the given or calling method's name (Model.belongsTo()), else the related class in camelCase. */
  private relationKey(): string {
    return this.relationName ?? Str.camel(this.model.constructor.name)
  }
}
