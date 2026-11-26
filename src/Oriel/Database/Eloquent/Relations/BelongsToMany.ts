import type { Row } from '@orieljs/contracts'
import { Collection } from '@orieljs/collections'
import type { Builder as QueryBuilder, ColumnRef } from '../../Query/Builder'
import { formatDateTime } from '../../Query/values'
import { Builder } from '../Builder'
import type { EloquentCollection } from '../Collection'
import { Pivot, type Model } from '../Model'
import type { Column, UntypedModel, WriteAttributes } from '../types'
import { Relation } from './Relation'

/** attach()/sync() accept ids, models, or { id: pivotAttributes }. */
export type PivotIds = unknown | readonly unknown[] | Record<string, Row>

export interface SyncChanges {
  attached: unknown[]
  detached: unknown[]
  updated: unknown[]
}

/**
 * Many-to-many through a pivot table: post.tags() → belongsToMany(Tag) over post_tag (post_id, tag_id).
 * Each related model carries its pivot row as `tag.pivot` (withPivot() adds columns, withTimestamps() the timestamps).
 */
export class BelongsToMany<R extends Model, P extends Model = Model> extends Relation<R, P, EloquentCollection<R>> {
  protected pivotColumns: string[] = []
  protected pivotTimestamps: [string, string] | undefined

  constructor(
    related: R,
    parent: P,
    readonly table: string,
    readonly foreignPivotKey: string,
    readonly relatedPivotKey: string,
    readonly parentKey: string,
    readonly relatedKey: string,
  ) {
    super(related, parent)
    this.join(this.table, this.model.qualifyColumn(this.relatedKey), '=', this.qualifyPivotColumn(this.relatedPivotKey))
    this.init()
  }

  qualifyPivotColumn(column: string): string {
    return column.includes('.') ? column : `${this.table}.${column}`
  }

  getTable(): string {
    return this.table
  }

  getForeignPivotKeyName(): string {
    return this.foreignPivotKey
  }

  getRelatedPivotKeyName(): string {
    return this.relatedPivotKey
  }

  getParentKey(): unknown {
    return this.parent.getAttribute(this.parentKey)
  }

  addConstraints(): void {
    this.where(this.qualifyPivotColumn(this.foreignPivotKey) as Column<R>, '=', this.getParentKey())
  }

  addEagerConstraints(models: P[]): void {
    this.whereIn(this.qualifyPivotColumn(this.foreignPivotKey) as Column<R>, this.keysOf(models, this.parentKey))
  }

  /** Extra pivot columns to load onto tag.pivot. */
  withPivot(...columns: Array<string | string[]>): this {
    this.pivotColumns.push(...columns.flat())
    return this
  }

  /** The pivot table has created_at/updated_at: they are set on attach() and loaded onto tag.pivot. */
  withTimestamps(createdAt = 'created_at', updatedAt = 'updated_at'): this {
    this.pivotTimestamps = [createdAt, updatedAt]
    return this.withPivot(createdAt, updatedAt)
  }

  wherePivot(column: string, operator: unknown, value?: unknown): this {
    const qualified = this.qualifyPivotColumn(column) as Column<R>
    return value === undefined ? this.where(qualified, operator) : this.where(qualified, String(operator), value)
  }

  wherePivotIn(column: string, values: readonly unknown[]): this {
    return this.whereIn(this.qualifyPivotColumn(column) as Column<R>, values)
  }

  /** Selects the related columns plus the pivot columns (as pivot_*), then moves those onto each model's pivot. */
  override async runSelect(): Promise<R[]> {
    const query = this.clone() as this
    if (!query.columns.length) query.columns = [`${this.model.getTable()}.*`]
    query.columns.push(...this.pivotSelectColumns())
    const models = (await Builder.prototype.runSelect.call(query)) as R[]
    for (const model of models) this.hydratePivot(model)
    return models
  }

  async getResults(): Promise<EloquentCollection<R>> {
    const key = this.getParentKey()
    return key === null || key === undefined ? this.getRelated().newCollection<R>() : this.get()
  }

  initRelation(models: P[], relation: string): P[] {
    for (const model of models) model.setRelation(relation, this.getRelated().newCollection<R>())
    return models
  }

  match(models: P[], results: R[], relation: string): P[] {
    const dictionary = new Map<string, R[]>()
    for (const result of results) {
      const key = String(result.pivot?.getAttribute(this.foreignPivotKey))
      const group = dictionary.get(key)
      if (group) group.push(result)
      else dictionary.set(key, [result])
    }
    for (const model of models) model.setRelation(relation, this.getRelated().newCollection(dictionary.get(String(model.getAttribute(this.parentKey))) ?? []))
    return models
  }

  protected override eagerPartitionColumn(): string {
    return this.qualifyPivotColumn(this.foreignPivotKey)
  }

  getRelationExistenceQuery(query: Builder<R>, _parentQuery: Builder<P>, columns: ColumnRef[] = ['*']): Builder<R> {
    this.aliasSelfTable(query)
    return query
      .select(...(columns as Array<Column<R>>))
      .join(this.table, this.model.qualifyColumn(this.relatedKey), '=', this.qualifyPivotColumn(this.relatedPivotKey))
      .whereColumn(this.parent.qualifyColumn(this.parentKey), '=', this.qualifyPivotColumn(this.foreignPivotKey))
  }

  // ---------------------------------------------------------------- the pivot table

  /** Inserts pivot rows for ids (or models, or { id: attributes }), with shared extra attributes. */
  async attach(ids: PivotIds, attributes: Row = {}): Promise<void> {
    const rows = [...this.parseIds(ids)].map(([id, extra]) => this.pivotRow(id, { ...attributes, ...extra }, true))
    if (rows.length) await this.newPivotQuery().insert(rows)
  }

  /** Deletes pivot rows for ids, or every pivot row of the parent. Returns how many were deleted. */
  async detach(ids?: PivotIds): Promise<number> {
    const query = this.newPivotQuery().where(this.foreignPivotKey, '=', this.getParentKey())
    if (ids !== undefined) {
      const list = [...this.parseIds(ids).keys()]
      if (!list.length) return 0
      query.whereIn(this.relatedPivotKey, list)
    }
    return query.delete()
  }

  /** Makes the pivot rows exactly ids: attaches the missing ones, detaches the others, updates given attributes. */
  async sync(ids: PivotIds, detaching = true): Promise<SyncChanges> {
    const changes: SyncChanges = { attached: [], detached: [], updated: [] }
    const wanted = this.parseIds(ids)
    const current = await this.currentPivotIds()
    const wantedKeys = new Set([...wanted.keys()].map(String))
    if (detaching) {
      const detach = current.filter((id) => !wantedKeys.has(String(id)))
      if (detach.length) {
        await this.detach(detach)
        changes.detached.push(...detach)
      }
    }
    const currentKeys = new Set(current.map(String))
    for (const [id, attributes] of wanted) {
      if (!currentKeys.has(String(id))) {
        await this.attach(id, attributes)
        changes.attached.push(id)
      } else if (Object.keys(attributes).length && (await this.updateExistingPivot(id, attributes)) > 0) {
        changes.updated.push(id)
      }
    }
    return changes
  }

  syncWithoutDetaching(ids: PivotIds): Promise<SyncChanges> {
    return this.sync(ids, false)
  }

  /** Attaches the ids that aren't attached and detaches the ones that are. */
  async toggle(ids: PivotIds): Promise<{ attached: unknown[]; detached: unknown[] }> {
    const current = new Set((await this.currentPivotIds()).map(String))
    const attached: unknown[] = []
    const detached: unknown[] = []
    for (const [id, attributes] of this.parseIds(ids)) {
      if (current.has(String(id))) {
        await this.detach(id)
        detached.push(id)
      } else {
        await this.attach(id, attributes)
        attached.push(id)
      }
    }
    return { attached, detached }
  }

  /** Updates the pivot row of one related id. Returns the number of affected rows. */
  async updateExistingPivot(id: unknown, attributes: Row): Promise<number> {
    const values = { ...attributes }
    if (this.pivotTimestamps) values[this.pivotTimestamps[1]] = formatDateTime(this.parent.freshTimestamp())
    return this.newPivotQuery()
      .where(this.foreignPivotKey, '=', this.getParentKey())
      .where(this.relatedPivotKey, '=', this.idOf(id))
      .update(values)
  }

  /** Saves a new related model and attaches it. */
  override create<const T extends object = Row>(attributes?: T & WriteAttributes<R, T>, pivotAttributes?: Row): Promise<R>
  override create(this: BelongsToMany<UntypedModel, P>, attributes?: Row, pivotAttributes?: Row): Promise<R>
  override async create(attributes?: Row, pivotAttributes: Row = {}): Promise<R> {
    const model = this.model.newInstance((attributes ?? {}) as Row) as R
    await model.save()
    await this.attach(model, pivotAttributes)
    return model
  }

  /** Saves a related model and attaches it. */
  async save(model: R, pivotAttributes: Row = {}): Promise<R> {
    await model.save()
    await this.attach(model, pivotAttributes)
    return model
  }

  /** A plain query builder on the pivot table. */
  newPivotQuery(): QueryBuilder<Row> {
    return this.connection.table(this.table)
  }

  private async currentPivotIds(): Promise<unknown[]> {
    return (await this.newPivotQuery().where(this.foreignPivotKey, '=', this.getParentKey()).pluck(this.relatedPivotKey)).all()
  }

  private pivotSelectColumns(): string[] {
    const columns = [...new Set([this.foreignPivotKey, this.relatedPivotKey, ...this.pivotColumns])]
    return columns.map((column) => `${this.table}.${column} as pivot_${column}`)
  }

  private hydratePivot(model: R): void {
    const attributes = model.getAttributes()
    const pivotValues: Row = {}
    const own: Row = {}
    for (const [key, value] of Object.entries(attributes)) {
      if (key.startsWith('pivot_')) pivotValues[key.slice(6)] = value
      else own[key] = value
    }
    model.setRawAttributes(own, true)
    const pivot = new Pivot().setTable(this.table)
    pivot.timestamps = this.pivotTimestamps !== undefined
    pivot.setRawAttributes(pivotValues, true)
    pivot.exists = true
    model.setRelation('pivot', pivot)
  }

  private pivotRow(id: unknown, attributes: Row, creating: boolean): Row {
    const row: Row = { ...attributes, [this.foreignPivotKey]: this.getParentKey(), [this.relatedPivotKey]: this.idOf(id) }
    if (this.pivotTimestamps && creating) {
      const now = formatDateTime(this.parent.freshTimestamp())
      row[this.pivotTimestamps[0]] ??= now
      row[this.pivotTimestamps[1]] ??= now
    }
    return row
  }

  /** ids → Map(id → extra pivot attributes). Models become their related key. */
  private parseIds(ids: PivotIds): Map<unknown, Row> {
    const parsed = new Map<unknown, Row>()
    if (ids instanceof Collection) ids = ids.all()
    if (Array.isArray(ids)) {
      for (const id of ids) parsed.set(this.idOf(id), {})
    } else if (ids !== null && typeof ids === 'object' && !this.isModel(ids)) {
      for (const [id, attributes] of Object.entries(ids as Record<string, Row>)) parsed.set(this.castKey(id), attributes)
    } else {
      parsed.set(this.idOf(ids), {})
    }
    return parsed
  }

  private idOf(id: unknown): unknown {
    return this.isModel(id) ? id.getAttribute(this.relatedKey) : id
  }

  private isModel(value: unknown): value is Model {
    return typeof value === 'object' && value !== null && typeof (value as Model).getAttribute === 'function' && typeof (value as Model).getTable === 'function'
  }

  /** Object keys are strings; numeric ones go back to numbers for integer keys. */
  private castKey(id: string): unknown {
    return this.model.getKeyType() === 'int' && /^\d+$/.test(id) ? Number(id) : id
  }
}
