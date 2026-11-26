import type { Row } from '@orieljs/contracts'
import { Str } from '@orieljs/support'
import { RelationNotFoundError } from '../../errors'
import type { ColumnRef } from '../../Query/Builder'
import type { Builder } from '../Builder'
import type { EloquentCollection } from '../Collection'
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
  /** The relation on each related model that chaperone() points back at the parent. */
  protected inverseRelationship: string | undefined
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

  /**
   * Laravel's chaperone(): every related model this relation loads, eagerly or lazily, or makes, gets the parent as
   * its `relation` (guessed when not given: post_id → post, the parent's class, owner), so reading it needs no query:
   * `comments() { return this.hasMany(Comment).chaperone() }`.
   */
  chaperone(relation?: string): this {
    const name = relation ?? this.guessInverseRelation()
    if (name === undefined || !this.model.isRelation(name)) throw new RelationNotFoundError(this.model.constructor.name, name ?? 'null')
    this.inverseRelationship = name
    return this
  }

  /** Laravel's inverse(): chaperone() under its other name. */
  inverse(relation?: string): this {
    return this.chaperone(relation)
  }

  withoutChaperone(): this {
    this.inverseRelationship = undefined
    return this
  }

  withoutInverse(): this {
    return this.withoutChaperone()
  }

  getInverseRelationship(): string | undefined {
    return this.inverseRelationship
  }

  /** The first of the possible names that is a relation of the related model. */
  protected guessInverseRelation(): string | undefined {
    return this.getPossibleInverseRelations().find((name) => this.model.isRelation(name))
  }

  /** Laravel's candidates: the morph name, the foreign key without the parent's key, the parent's class, owner, parent. */
  protected getPossibleInverseRelations(): string[] {
    const key = this.parent.getKeyName()
    const names = [
      this.morph ? Str.beforeLast(this.getMorphType()!, '_type') : '',
      Str.camel(Str.beforeLast(this.getForeignKeyName(), key)),
      Str.camel(Str.beforeLast(this.parent.getForeignKey(), key)),
      Str.camel(this.parent.constructor.name),
      'owner',
      this.parent.constructor === this.model.constructor ? 'parent' : '',
    ]
    return [...new Set(names.filter((name) => name !== ''))]
  }

  /** Sets the parent on a related model, when chaperone() named the relation. */
  protected applyInverseRelationToModel<M extends R | null | undefined>(model: M, parent: P = this.parent): M {
    if (model && this.inverseRelationship !== undefined) model.setRelation(this.inverseRelationship, parent)
    return model
  }

  protected applyInverseRelationToMany(models: R[], parent: P = this.parent): R[] {
    for (const model of models) this.applyInverseRelationToModel(model, parent)
    return models
  }

  /** The relation query's rows (get(), first(), paginate(), …), pointing back at the parent with chaperone(). */
  override async runSelect(): Promise<R[]> {
    return this.applyInverseRelationToMany(await super.runSelect())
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
    return this.applyInverseRelationToModel(model)
  }

  async saveMany(models: Iterable<R>): Promise<R[]> {
    const saved: R[] = []
    for (const model of models) saved.push(await this.save(model))
    return saved
  }

  /** One related model per record, in the related model's Eloquent collection. */
  async createMany(records: Row[]): Promise<EloquentCollection<R>> {
    const created: R[] = []
    for (const record of records) created.push(await this.create(record))
    return this.getRelated().newCollection(created)
  }

  protected override eagerPartitionColumn(): string {
    return this.foreignKey
  }

  getRelationExistenceQuery(query: Builder<R>, _parentQuery: Builder<P>, columns: ColumnRef[] = ['*']): Builder<R> {
    const alias = this.aliasSelfTable(query)
    const foreignKey = alias === undefined ? this.foreignKey : `${alias}.${this.getForeignKeyName()}`
    query.select(...(columns as Array<Column<R>>)).whereColumn(this.getQualifiedParentKeyName(), '=', foreignKey)
    if (this.morph) {
      const type = alias === undefined ? this.morph.type : `${alias}.${this.morph.type.slice(this.morph.type.lastIndexOf('.') + 1)}`
      query.where(type as Column<R>, '=', this.morph.value)
    }
    return query
  }
}
