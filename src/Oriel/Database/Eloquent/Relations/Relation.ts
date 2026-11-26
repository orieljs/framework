import type { Collection } from '@orieljs/collections'
import type { ColumnRef } from '../../Query/Builder'
import { Expression } from '../../Query/Expression'
import { Builder } from '../Builder'
import type { Model } from '../Model'
import { relationConstraintsEnabled } from './constraints'
import { getMorphedModel, morphMap } from './morphMap'

/**
 * A relation is the related model's query builder, constrained to the parent: post.comments() is a
 * Builder<Comment> with `where comments.post_id = ?`, so every builder method (where, orderBy, paginate, a local
 * scope, …) works on it. Subclasses add eager loading (addEagerConstraints/initRelation/match) and the existence
 * queries behind has()/whereHas()/withCount().
 */
/** Counts the aliases self-referencing existence queries take (Laravel's getRelationCountHash()). */
let selfAliases = 0

export abstract class Relation<R extends Model = Model, P extends Model = Model, Result = unknown> extends Builder<R> {
  /** The name the relation is loaded under (set when resolved by name, for eager loading and associate()). */
  relationName: string | undefined

  /** Laravel's Relation::morphMap(): { post: Post } stores 'post' instead of 'Post' in *_type columns. */
  static morphMap(map?: Record<string, typeof Model>, merge = true): Record<string, typeof Model> {
    return morphMap(map, merge)
  }

  static getMorphedModel(alias: string): typeof Model | undefined {
    return getMorphedModel(alias)
  }

  protected constructor(
    related: R,
    readonly parent: P,
  ) {
    super(related)
    related.registerGlobalScopes(this)
    related.registerDefaultEagerLoads(this)
  }

  getParent(): P {
    return this.parent
  }

  getRelated(): R {
    return this.model
  }

  /**
   * When the related table is the parent's own (a category's children, a user's followers), the existence query reads it
   * under an alias, `oriel_reserved_<n>`, so its columns aren't the outer row's. The related model takes the alias as its
   * table, so its qualified columns (keys, soft deletes, a constraint's qualifyColumn()) follow. Returns the alias, or
   * undefined when the tables differ.
   */
  protected aliasSelfTable(query: Builder<R>): string | undefined {
    const table = query.getModel().getTable()
    if (table !== this.parent.getTable()) return undefined
    const alias = Relation.reserveAlias()
    query.from(`${table} as ${alias}`)
    query.getModel().setTable(alias)
    return alias
  }

  /** A new `oriel_reserved_<n>` alias, for a table a query reads twice. */
  protected static reserveAlias(): string {
    return `oriel_reserved_${selfAliases++}`
  }

  /**
   * @internal After an eager load's constraint: a limit() or offset() set there applies to each parent, as in Laravel 11,
   * on the relations that know the column holding the parent's key.
   */
  limitEagerPerParent(): void {
    const column = this.eagerPartitionColumn()
    if (column !== undefined) this.limitPerGroup(column)
  }

  /** The column of the eager query holding each row's parent key; undefined where a per-parent limit makes no sense. */
  protected eagerPartitionColumn(): string | undefined {
    return undefined
  }

  /** Subclasses call this last in their constructor: adds the per-parent constraints unless eager loading. */
  protected init(): void {
    if (relationConstraintsEnabled()) this.addConstraints()
  }

  /** The constraints for one parent: where comments.post_id = post.id. */
  abstract addConstraints(): void

  /** The constraints for many parents: where comments.post_id in (…). */
  abstract addEagerConstraints(models: P[]): void

  /** Sets the empty value (null or an empty collection) on every parent. */
  abstract initRelation(models: P[], relation: string): P[]

  /** Distributes the eagerly loaded results to their parents. */
  abstract match(models: P[], results: R[], relation: string): P[]

  /** The relation's value for this parent (a model, null or a collection). */
  abstract getResults(): Promise<Result>

  /** The query of has()/whereHas(): related rows that belong to the outer query's current row. */
  abstract getRelationExistenceQuery(query: Builder<R>, parentQuery: Builder<P>, columns?: ColumnRef[]): Builder<R>

  /** Runs the eager query. */
  getEager(): Promise<Collection<R>> {
    return this.get()
  }

  /** select count(*) … for withCount() and has('comments', '>=', 3). */
  getRelationExistenceCountQuery(query: Builder<R>, parentQuery: Builder<P>): Builder<R> {
    return this.getRelationExistenceQuery(query, parentQuery, [new Expression('count(*)')])
  }

  /** The distinct non-null values of `key` on the models (the eager whereIn list). */
  protected keysOf(models: Model[], key: string): unknown[] {
    const seen = new Map<string, unknown>()
    for (const model of models) {
      const value = model.getAttribute(key)
      if (value !== null && value !== undefined) seen.set(String(value), value)
    }
    return [...seen.values()]
  }
}
