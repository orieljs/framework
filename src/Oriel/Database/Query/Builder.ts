import { sql } from 'kysely'
import type { Operator, QueryBuilder, Row } from '@orieljs/contracts'
import { Collection, LazyCollection } from '@orieljs/collections'
import type { Connection } from '../Connection'
import { LogicError } from '../errors'
import { AbstractPaginator } from '../Pagination/AbstractPaginator'
import { Cursor, CursorPaginator } from '../Pagination/CursorPaginator'
import { LengthAwarePaginator } from '../Pagination/LengthAwarePaginator'
import { Paginator } from '../Pagination/Paginator'
import { Expression } from './Expression'
import { Grammar } from './Grammar'

/** The row number column limitPerGroup() adds; it never reaches the rows a query returns. */
export const GROUP_ROW = 'oriel_row'

export type WhereBoolean = 'and' | 'or'
export type Direction = 'asc' | 'desc'
export type ColumnRef = string | Expression

export type Where =
  | { type: 'basic'; column: ColumnRef | Builder<unknown>; operator: string; value: unknown; boolean: WhereBoolean }
  | { type: 'in'; column: ColumnRef; values: readonly unknown[] | Builder<unknown>; not: boolean; boolean: WhereBoolean }
  | { type: 'null'; column: ColumnRef; not: boolean; boolean: WhereBoolean }
  | { type: 'between'; column: ColumnRef; values: readonly [unknown, unknown]; not: boolean; boolean: WhereBoolean }
  | { type: 'like'; column: ColumnRef; value: string; caseSensitive: boolean; not: boolean; boolean: WhereBoolean }
  | { type: 'column'; first: ColumnRef; operator: string; second: ColumnRef; boolean: WhereBoolean }
  | { type: 'nested'; query: Builder<unknown>; not: boolean; boolean: WhereBoolean }
  | { type: 'exists'; query: Builder<unknown>; not: boolean; boolean: WhereBoolean }
  | { type: 'raw'; sql: string; bindings: readonly unknown[]; boolean: WhereBoolean }
  | { type: 'date'; part: DatePart; column: ColumnRef; operator: string; value: unknown; boolean: WhereBoolean }

/** The part of a date or time column a date where clause compares (whereDate() → 'date', whereYear() → 'year', …). */
export type DatePart = 'date' | 'time' | 'day' | 'month' | 'year'
/** What a date where clause compares with: a Date (read in UTC), a string, a number, or DB.raw(). */
export type DateWhereValue = Date | string | number | Expression
/** whereDate('published_at', '2026-01-05') or whereDate('published_at', '>=', new Date()). */
export type DateWhereArgs = [value: DateWhereValue] | [operator: string, value: DateWhereValue]

export type Having =
  | { column: ColumnRef; operator: string; value: unknown; boolean: WhereBoolean }
  | { raw: Expression; boolean: WhereBoolean }

export type Order = { column: ColumnRef; direction: Direction } | { raw: Expression }
/** A column, an expression, or `(subquery) as alias` (`exists (subquery) as alias` with exists). */
export type SelectColumn = ColumnRef | { query: Builder<unknown>; as: string; exists?: boolean }

type NestedCallback<Q> = (query: Q) => unknown

/** The value when()'s callback receives: the condition's type without its falsy members. */
export type Truthy<V> = Exclude<V, false | 0 | 0n | '' | null | undefined>

/** Pages through a query lazily, one chunk per query (lazy()). */
async function* chunksOf<T>(query: Builder<T>, chunkSize: number): AsyncGenerator<T> {
  for (let page = 1; ; page++) {
    const results = await query.clone().forPage(page, chunkSize).runSelect()
    yield* results
    if (results.length < chunkSize) return
  }
}

/** Pages through a query lazily by key (lazyById()). */
async function* chunksById<T>(query: Builder<T>, chunkSize: number, column: string, alias: string): AsyncGenerator<T> {
  let lastId: unknown
  for (;;) {
    const results = await query.clone().forPageAfterId(chunkSize, lastId, column).runSelect()
    yield* results
    if (results.length < chunkSize) return
    lastId = keyOf(results.at(-1), alias)
  }
}

/** Reads the chunkById key from a row or a model. */
function keyOf(item: unknown, alias: string): unknown {
  const value = (item as Record<string, unknown> | undefined)?.[alias]
  if (value === undefined || value === null) {
    throw new LogicError(`The chunkById operation was aborted because the [${alias}] column is not present in the query result.`)
  }
  return value
}

const pad = (value: number, width = 2): string => String(value).padStart(width, '0')

/**
 * Laravel's date where values: a Date becomes the compared part in UTC (the storage time zone), days and months are
 * zero-padded (sprintf('%02d')) so SQLite's strftime() text compares equal, and other numbers are sent as text (SQLite
 * binds a JavaScript number as a real, and cast(2026.0 as text) is '2026.0'). Expressions pass through.
 */
function dateWhereValue(part: DatePart, value: DateWhereValue): unknown {
  if (value instanceof Expression) return value
  if (value instanceof Date) {
    if (part === 'date') return `${pad(value.getUTCFullYear(), 4)}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`
    if (part === 'time') return `${pad(value.getUTCHours())}:${pad(value.getUTCMinutes())}:${pad(value.getUTCSeconds())}`
    if (part === 'day') return pad(value.getUTCDate())
    if (part === 'month') return pad(value.getUTCMonth() + 1)
    return String(value.getUTCFullYear())
  }
  if (part === 'day' || part === 'month') return pad(Math.trunc(Number(value)) || 0)
  return typeof value === 'number' ? String(value) : value
}

/**
 * The builders a method copied for itself (find(), value(), pluck(), a paginator): only that call holds them, so
 * first(), runSelect() and the global scopes run on them without copying them again.
 */
const privateCopies = new WeakSet<object>()

const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !(value instanceof Expression) && !(value instanceof Builder) && !Array.isArray(value)

/** The key a selected column comes back under: 'users.name' → 'name', 'name as n' → 'n'. */
export function columnKey(column: string): string {
  const alias = /\s+as\s+/i.exec(column)
  if (alias) return column.slice(alias.index + alias[0].length).trim()
  return column.split('.').pop()!.trim()
}

/**
 * Laravel's query builder: DB.table('users').where('votes', '>', 100).get().
 * Implements the QueryBuilder contract other components use (Queue, Cache, Session, Validation).
 */
export class Builder<T = Row> implements QueryBuilder<T> {
  readonly grammar: Grammar
  columns: SelectColumn[] = []
  distinctRows = false
  fromTable: string | Expression | undefined
  joins: JoinClause[] = []
  wheres: Where[] = []
  groups: ColumnRef[] = []
  havings: Having[] = []
  orders: Order[] = []
  limitValue: number | undefined
  offsetValue: number | undefined
  /** A limit and offset per value of `column` (each parent of an eager load), compiled as a window (limitPerGroup()). */
  groupLimit: { column: string; limit: number | undefined; offset: number | undefined } | undefined
  lockMode: 'update' | 'share' | undefined

  constructor(
    readonly connection: Connection,
    table?: string | Expression,
  ) {
    this.grammar = new Grammar(connection.getDriverName())
    this.fromTable = table
  }

  // ---------------------------------------------------------------- building

  from(table: string | Expression): this {
    this.fromTable = table
    return this
  }

  select(...columns: Array<ColumnRef | ColumnRef[]>): this {
    this.columns = columns.flat()
    return this
  }

  addSelect(...columns: Array<ColumnRef | ColumnRef[]>): this {
    this.columns.push(...columns.flat())
    return this
  }

  selectRaw(expression: string, bindings: readonly unknown[] = []): this {
    this.columns.push(new Expression(expression, bindings))
    return this
  }

  /** Adds `(subquery) as alias` to the select list. */
  selectSub(query: Builder<unknown>, as: string): this {
    if (!this.columns.length) this.columns.push('*')
    this.columns.push({ query, as })
    return this
  }

  distinct(): this {
    this.distinctRows = true
    return this
  }

  where(column: ColumnRef, value: unknown): this
  where(column: ColumnRef, operator: Operator | string, value: unknown): this
  where(conditions: Row): this
  where(callback: NestedCallback<Builder<T>>): this
  where(...args: unknown[]): this {
    return this.addWhere('and', args)
  }

  orWhere(column: ColumnRef, value: unknown): this
  orWhere(column: ColumnRef, operator: Operator | string, value: unknown): this
  orWhere(conditions: Row): this
  orWhere(callback: NestedCallback<Builder<T>>): this
  orWhere(...args: unknown[]): this {
    return this.addWhere('or', args)
  }

  /** where not (…): whereNot(q => q.where('a', 1).orWhere('b', 2)). */
  whereNot(callback: NestedCallback<Builder<T>>): this {
    return this.addNested(callback, 'and', true)
  }

  orWhereNot(callback: NestedCallback<Builder<T>>): this {
    return this.addNested(callback, 'or', true)
  }

  whereIn(column: ColumnRef, values: readonly unknown[] | Builder<unknown>): this {
    this.wheres.push({ type: 'in', column, values: Array.isArray(values) ? [...values] : values, not: false, boolean: 'and' })
    return this
  }

  orWhereIn(column: ColumnRef, values: readonly unknown[] | Builder<unknown>): this {
    this.wheres.push({ type: 'in', column, values: Array.isArray(values) ? [...values] : values, not: false, boolean: 'or' })
    return this
  }

  whereNotIn(column: ColumnRef, values: readonly unknown[] | Builder<unknown>): this {
    this.wheres.push({ type: 'in', column, values: Array.isArray(values) ? [...values] : values, not: true, boolean: 'and' })
    return this
  }

  orWhereNotIn(column: ColumnRef, values: readonly unknown[] | Builder<unknown>): this {
    this.wheres.push({ type: 'in', column, values: Array.isArray(values) ? [...values] : values, not: true, boolean: 'or' })
    return this
  }

  whereNull(columns: ColumnRef | ColumnRef[]): this {
    for (const column of [columns].flat()) this.wheres.push({ type: 'null', column, not: false, boolean: 'and' })
    return this
  }

  orWhereNull(column: ColumnRef): this {
    this.wheres.push({ type: 'null', column, not: false, boolean: 'or' })
    return this
  }

  whereNotNull(columns: ColumnRef | ColumnRef[]): this {
    for (const column of [columns].flat()) this.wheres.push({ type: 'null', column, not: true, boolean: 'and' })
    return this
  }

  orWhereNotNull(column: ColumnRef): this {
    this.wheres.push({ type: 'null', column, not: true, boolean: 'or' })
    return this
  }

  whereBetween(column: ColumnRef, values: readonly [unknown, unknown]): this {
    this.wheres.push({ type: 'between', column, values, not: false, boolean: 'and' })
    return this
  }

  orWhereBetween(column: ColumnRef, values: readonly [unknown, unknown]): this {
    this.wheres.push({ type: 'between', column, values, not: false, boolean: 'or' })
    return this
  }

  whereNotBetween(column: ColumnRef, values: readonly [unknown, unknown]): this {
    this.wheres.push({ type: 'between', column, values, not: true, boolean: 'and' })
    return this
  }

  /** Compares the date part of a column: whereDate('published_at', '2026-01-05'), whereDate('published_at', '<', new Date()). */
  whereDate(column: ColumnRef, ...args: DateWhereArgs): this {
    return this.addDateBasedWhere('date', column, args, 'and')
  }

  orWhereDate(column: ColumnRef, ...args: DateWhereArgs): this {
    return this.addDateBasedWhere('date', column, args, 'or')
  }

  /** Compares the time of day: whereTime('published_at', '>=', '09:00:00'). */
  whereTime(column: ColumnRef, ...args: DateWhereArgs): this {
    return this.addDateBasedWhere('time', column, args, 'and')
  }

  orWhereTime(column: ColumnRef, ...args: DateWhereArgs): this {
    return this.addDateBasedWhere('time', column, args, 'or')
  }

  /** Compares the day of the month: whereDay('published_at', 5). */
  whereDay(column: ColumnRef, ...args: DateWhereArgs): this {
    return this.addDateBasedWhere('day', column, args, 'and')
  }

  orWhereDay(column: ColumnRef, ...args: DateWhereArgs): this {
    return this.addDateBasedWhere('day', column, args, 'or')
  }

  /** Compares the month: whereMonth('published_at', 12). */
  whereMonth(column: ColumnRef, ...args: DateWhereArgs): this {
    return this.addDateBasedWhere('month', column, args, 'and')
  }

  orWhereMonth(column: ColumnRef, ...args: DateWhereArgs): this {
    return this.addDateBasedWhere('month', column, args, 'or')
  }

  /** Compares the year: whereYear('published_at', '>=', 2026). */
  whereYear(column: ColumnRef, ...args: DateWhereArgs): this {
    return this.addDateBasedWhere('year', column, args, 'and')
  }

  orWhereYear(column: ColumnRef, ...args: DateWhereArgs): this {
    return this.addDateBasedWhere('year', column, args, 'or')
  }

  /**
   * Laravel's whereLike(): the value is the pattern, `%` and `_` included (`whereLike('title', `%${term}%`)`).
   * Case-insensitive unless caseSensitive: ilike on Postgres, like on MySQL and SQLite (their like already ignores
   * case: MySQL through the column's collation, SQLite for ASCII letters). Case-sensitive is like on Postgres,
   * like binary on MySQL and glob on SQLite.
   */
  whereLike(column: ColumnRef, value: string, caseSensitive = false, boolean: WhereBoolean = 'and', not = false): this {
    this.wheres.push({ type: 'like', column, value, caseSensitive, not, boolean })
    return this
  }

  orWhereLike(column: ColumnRef, value: string, caseSensitive = false): this {
    return this.whereLike(column, value, caseSensitive, 'or')
  }

  whereNotLike(column: ColumnRef, value: string, caseSensitive = false, boolean: WhereBoolean = 'and'): this {
    return this.whereLike(column, value, caseSensitive, boolean, true)
  }

  orWhereNotLike(column: ColumnRef, value: string, caseSensitive = false): this {
    return this.whereNotLike(column, value, caseSensitive, 'or')
  }

  /** Compares two columns: whereColumn('updated_at', '>', 'created_at'). */
  whereColumn(first: ColumnRef, operatorOrSecond: string, second?: ColumnRef, boolean: WhereBoolean = 'and'): this {
    const [operator, other] = second === undefined ? ['=', operatorOrSecond] : [operatorOrSecond, second]
    this.grammar.operator(operator)
    this.wheres.push({ type: 'column', first, operator, second: other, boolean })
    return this
  }

  orWhereColumn(first: ColumnRef, operatorOrSecond: string, second?: ColumnRef): this {
    return this.whereColumn(first, operatorOrSecond, second, 'or')
  }

  whereRaw(sql: string, bindings: readonly unknown[] = [], boolean: WhereBoolean = 'and'): this {
    this.wheres.push({ type: 'raw', sql, bindings, boolean })
    return this
  }

  orWhereRaw(sql: string, bindings: readonly unknown[] = []): this {
    return this.whereRaw(sql, bindings, 'or')
  }

  whereExists(query: Builder<unknown> | NestedCallback<Builder<Row>>, boolean: WhereBoolean = 'and', not = false): this {
    const sub = query instanceof Builder ? query : this.subQuery(query)
    this.wheres.push({ type: 'exists', query: sub, not, boolean })
    return this
  }

  orWhereExists(query: Builder<unknown> | NestedCallback<Builder<Row>>): this {
    return this.whereExists(query, 'or')
  }

  whereNotExists(query: Builder<unknown> | NestedCallback<Builder<Row>>): this {
    return this.whereExists(query, 'and', true)
  }

  /** `(select …) <operator> value`: used by has('comments', '>=', 3). */
  whereSub(query: Builder<unknown>, operator: string, value: unknown, boolean: WhereBoolean = 'and'): this {
    this.grammar.operator(operator)
    this.wheres.push({ type: 'basic', column: query, operator, value, boolean })
    return this
  }

  /** Appends another builder's where clauses as one nested group. */
  addNestedWhereQuery(query: Builder<unknown>, boolean: WhereBoolean = 'and', not = false): this {
    if (query.wheres.length) this.wheres.push({ type: 'nested', query, not, boolean })
    return this
  }

  join(table: string | Expression, first: ColumnRef | ((join: JoinClause) => unknown), operator?: string, second?: ColumnRef, type: JoinType = 'inner'): this {
    const clause = new JoinClause(this, type, table)
    if (typeof first === 'function') first(clause)
    else clause.on(first, operator!, second)
    this.joins.push(clause)
    return this
  }

  leftJoin(table: string | Expression, first: ColumnRef | ((join: JoinClause) => unknown), operator?: string, second?: ColumnRef): this {
    return this.join(table, first, operator, second, 'left')
  }

  rightJoin(table: string | Expression, first: ColumnRef | ((join: JoinClause) => unknown), operator?: string, second?: ColumnRef): this {
    return this.join(table, first, operator, second, 'right')
  }

  crossJoin(table: string | Expression): this {
    this.joins.push(new JoinClause(this, 'cross', table))
    return this
  }

  groupBy(...columns: ColumnRef[]): this {
    this.groups.push(...columns)
    return this
  }

  having(column: ColumnRef, operatorOrValue: unknown, value?: unknown, boolean: WhereBoolean = 'and'): this {
    const [operator, operand] = value === undefined ? ['=', operatorOrValue] : [String(operatorOrValue), value]
    this.grammar.operator(operator)
    this.havings.push({ column, operator, value: operand, boolean })
    return this
  }

  havingRaw(sql: string, bindings: readonly unknown[] = [], boolean: WhereBoolean = 'and'): this {
    this.havings.push({ raw: new Expression(sql, bindings), boolean })
    return this
  }

  orderBy(column: ColumnRef, direction: Direction | Uppercase<Direction> = 'asc'): this {
    const normalized = direction.toLowerCase()
    if (normalized !== 'asc' && normalized !== 'desc') throw new LogicError('Order direction must be "asc" or "desc".')
    this.orders.push({ column, direction: normalized })
    return this
  }

  orderByDesc(column: ColumnRef): this {
    return this.orderBy(column, 'desc')
  }

  latest(column: ColumnRef = 'created_at'): this {
    return this.orderBy(column, 'desc')
  }

  oldest(column: ColumnRef = 'created_at'): this {
    return this.orderBy(column, 'asc')
  }

  inRandomOrder(): this {
    this.orders.push({ raw: this.grammar.compileRandom() })
    return this
  }

  orderByRaw(sql: string, bindings: readonly unknown[] = []): this {
    this.orders.push({ raw: new Expression(sql, bindings) })
    return this
  }

  /** Removes existing orders, optionally adding a new one. */
  reorder(column?: ColumnRef, direction: Direction = 'asc'): this {
    this.orders = []
    return column === undefined ? this : this.orderBy(column, direction)
  }

  limit(count: number): this {
    this.limitValue = count >= 0 ? Math.trunc(count) : undefined
    return this
  }

  take(count: number): this {
    return this.limit(count)
  }

  offset(count: number): this {
    this.offsetValue = Math.max(0, Math.trunc(count))
    return this
  }

  skip(count: number): this {
    return this.offset(count)
  }

  forPage(page: number, perPage = 15): this {
    return this.offset((Math.max(1, page) - 1) * perPage).limit(perPage)
  }

  lockForUpdate(): this {
    this.lockMode = 'update'
    return this
  }

  sharedLock(): this {
    this.lockMode = 'share'
    return this
  }

  /**
   * Laravel's when(): callback(query, value) runs when the value is truthy, otherwise(query, value) when it is falsy.
   * A function value is called with the query first and its result is the value. Truthiness is JavaScript's, so `'0'`
   * and `[]` are truthy: a `?active=0` filter applies, where Laravel would skip it. Returns the query; what the
   * callbacks return is ignored.
   *
   * @example
   * Post.query().when(request.query('q'), (query, q) => query.whereLike('title', `%${q}%`))
   */
  when<V>(value: (query: this) => V, callback: (query: this, value: Truthy<V>) => unknown, otherwise?: (query: this, value: V) => unknown): this
  when<V>(value: V, callback: (query: this, value: Truthy<V>) => unknown, otherwise?: (query: this, value: V) => unknown): this
  when(value: unknown, callback: (query: this, value: unknown) => unknown, otherwise?: (query: this, value: unknown) => unknown): this {
    const resolved = typeof value === 'function' ? (value as (query: this) => unknown)(this) : value
    if (resolved) callback(this, resolved)
    else otherwise?.(this, resolved)
    return this
  }

  /** Laravel's unless(): when() with the condition reversed. callback(query, value) runs when the value is falsy. */
  unless<V>(value: (query: this) => V, callback: (query: this, value: V) => unknown, otherwise?: (query: this, value: Truthy<V>) => unknown): this
  unless<V>(value: V, callback: (query: this, value: V) => unknown, otherwise?: (query: this, value: Truthy<V>) => unknown): this
  unless(value: unknown, callback: (query: this, value: unknown) => unknown, otherwise?: (query: this, value: unknown) => unknown): this {
    const resolved = typeof value === 'function' ? (value as (query: this) => unknown)(this) : value
    if (!resolved) callback(this, resolved)
    else otherwise?.(this, resolved)
    return this
  }

  tap(callback: (query: this) => unknown): this {
    callback(this)
    return this
  }

  // ---------------------------------------------------------------- reading

  async get(): Promise<Collection<T>> {
    return this.newCollection(await this.runSelect())
  }

  /** The collection get() and chunk() hand out (Eloquent's builder makes the model's collection). */
  protected newCollection(items: T[]): Collection<T> {
    return new Collection(items)
  }

  /** The raw rows, without a Collection around them. */
  async runSelect(): Promise<T[]> {
    const rows = (await this.connection.execute<T>(this.grammar.compileSelect(this))).rows
    if (this.groupLimit) for (const row of rows) delete (row as Row)[GROUP_ROW]
    return rows
  }

  /**
   * @internal Eager loading (Laravel 11's groupLimit()): the limit and offset set so far apply to each value of `column`,
   * the parent's key, instead of to the whole query. Compiled as row_number() over (partition by …).
   */
  limitPerGroup(column: string): this {
    if (this.limitValue === undefined && this.offsetValue === undefined) return this
    this.groupLimit = { column, limit: this.limitValue, offset: this.offsetValue }
    this.limitValue = undefined
    this.offsetValue = undefined
    return this
  }

  async first(): Promise<T | undefined> {
    const rows = await this.copyForRun().limit(1).runSelect()
    return rows[0]
  }

  async find(id: unknown, keyName = 'id'): Promise<T | undefined> {
    return this.privateCopy().where(keyName, '=', id).first()
  }

  async value<V = unknown>(column: string): Promise<V | undefined> {
    const row = (await this.privateCopy().select(column).first()) as Row | undefined
    return row?.[columnKey(column)] as V | undefined
  }

  async pluck<V = unknown>(column: string): Promise<Collection<V>> {
    const rows = (await this.privateCopy().select(column).runSelect()) as Row[]
    const key = columnKey(column)
    return new Collection(rows.map((row) => row[key] as V))
  }

  async count(column: ColumnRef = '*'): Promise<number> {
    return Number((await this.aggregate('count', column)) ?? 0)
  }

  async min<V = unknown>(column: ColumnRef): Promise<V | undefined> {
    return (await this.aggregate('min', column)) as V | undefined
  }

  async max<V = unknown>(column: ColumnRef): Promise<V | undefined> {
    return (await this.aggregate('max', column)) as V | undefined
  }

  async sum(column: ColumnRef): Promise<number> {
    return Number((await this.aggregate('sum', column)) ?? 0)
  }

  async avg(column: ColumnRef): Promise<number | undefined> {
    const result = await this.aggregate('avg', column)
    return result === null || result === undefined ? undefined : Number(result)
  }

  async aggregate(fn: 'count' | 'min' | 'max' | 'sum' | 'avg', column: ColumnRef): Promise<unknown> {
    const result = await this.connection.execute<{ aggregate: unknown }>(this.grammar.compileAggregate(this, fn, column))
    return result.rows[0]?.aggregate ?? undefined
  }

  async exists(): Promise<boolean> {
    const result = await this.connection.execute<{ exists: unknown }>(this.grammar.compileExists(this))
    const value = result.rows[0]?.exists
    return value === true || value === 1 || value === '1' || value === 't'
  }

  async doesntExist(): Promise<boolean> {
    return !(await this.exists())
  }

  // ---------------------------------------------------------------- writing

  async insert(values: Row | Row[]): Promise<void> {
    const rows = Array.isArray(values) ? values : [values]
    if (!rows.length) return
    await this.connection.execute(this.grammar.compileInsert(this, rows))
  }

  /** Inserts one row and returns its auto-increment id. */
  async insertGetId(values: Row, keyName = 'id'): Promise<number | string> {
    const result = await this.connection.execute<Row>(this.grammar.compileInsertGetId(this, values, keyName))
    if (this.connection.getDriverName() === 'pgsql') return result.rows[0]![keyName] as number | string
    return Number(result.insertId)
  }

  /** Inserts rows, skipping the ones that violate a unique constraint. Returns how many were inserted. */
  async insertOrIgnore(values: Row | Row[]): Promise<number> {
    const rows = Array.isArray(values) ? values : [values]
    if (!rows.length) return 0
    return Number((await this.connection.execute(this.grammar.compileInsertOrIgnore(this, rows))).numAffectedRows ?? 0)
  }

  async update(values: Row): Promise<number> {
    if (!Object.keys(values).length) return 0
    return Number((await this.connection.execute(this.grammar.compileUpdate(this, values))).numAffectedRows ?? 0)
  }

  /** Updates the row matching attributes, or inserts attributes + values. */
  async updateOrInsert(attributes: Row, values: Row = {}): Promise<boolean> {
    if (!(await this.clone().where(attributes).exists())) {
      await this.insert({ ...attributes, ...values })
      return true
    }
    if (!Object.keys(values).length) return true
    await this.clone().where(attributes).update(values)
    return true
  }

  /**
   * Inserts rows, updating `update` (default: every inserted column except uniqueBy) when a row already exists.
   * uniqueBy must be a primary key or unique index (Postgres and SQLite need it for ON CONFLICT).
   */
  async upsert(values: Row | Row[], uniqueBy: string[], update?: string[]): Promise<number> {
    const rows = Array.isArray(values) ? values : [values]
    if (!rows.length) return 0
    const columns = update ?? Object.keys(rows[0]!).filter((column) => !uniqueBy.includes(column))
    if (!columns.length) return this.insertOrIgnore(rows)
    return Number((await this.connection.execute(this.grammar.compileUpsert(this, rows, uniqueBy, columns))).numAffectedRows ?? 0)
  }

  async increment(column: string, amount = 1, extra: Row = {}): Promise<number> {
    return this.update({ ...extra, [column]: sql`${this.grammar.wrap(column)} + ${amount}` })
  }

  async decrement(column: string, amount = 1, extra: Row = {}): Promise<number> {
    return this.update({ ...extra, [column]: sql`${this.grammar.wrap(column)} - ${amount}` })
  }

  async delete(id?: unknown): Promise<number> {
    if (id !== undefined) this.where('id', '=', id)
    return Number((await this.connection.execute(this.grammar.compileDelete(this))).numAffectedRows ?? 0)
  }

  async truncate(): Promise<void> {
    for (const statement of this.grammar.compileTruncate(this)) await this.connection.execute(statement)
    if (this.connection.getDriverName() === 'sqlite') {
      const sequence = await this.connection.select("select name from sqlite_master where type = 'table' and name = 'sqlite_sequence'")
      if (sequence.length) await this.connection.statement('delete from sqlite_sequence where name = ?', [String(this.requireTable())])
    }
  }

  // ---------------------------------------------------------------- pagination and chunking

  /**
   * Paginates with a total count (two queries: count, then the page). The page comes from ?page= on the current
   * request unless given: DB.table('users').orderBy('id').paginate(15).
   */
  async paginate(perPage?: number, columns: ColumnRef[] = ['*'], pageName = 'page', page?: number): Promise<LengthAwarePaginator<T>> {
    const size = perPage ?? this.defaultPerPage()
    const current = page ?? AbstractPaginator.resolveCurrentPage(pageName)
    const total = await this.privateCopy().count()
    const items = total > 0 ? await this.privateCopy().withColumns(columns).forPage(current, size).runSelect() : []
    return new LengthAwarePaginator(this.newCollection(items), total, size, current, { path: AbstractPaginator.resolveCurrentPath(), pageName })
  }

  /** Paginates without a count: fetches perPage + 1 rows to know whether there is a next page. */
  async simplePaginate(perPage?: number, columns: ColumnRef[] = ['*'], pageName = 'page', page?: number): Promise<Paginator<T>> {
    const size = perPage ?? this.defaultPerPage()
    const current = page ?? AbstractPaginator.resolveCurrentPage(pageName)
    const items = await this.privateCopy().withColumns(columns).offset((current - 1) * size).limit(size + 1).runSelect()
    return new Paginator(this.newCollection(items), size, current, { path: AbstractPaginator.resolveCurrentPath(), pageName })
  }

  /**
   * Paginates by the ordered columns' values instead of an offset. Needs an orderBy (Eloquent adds the primary key);
   * the cursor comes from ?cursor= on the current request unless given.
   */
  async cursorPaginate(perPage?: number, columns: ColumnRef[] = ['*'], cursorName = 'cursor', cursor?: Cursor | string): Promise<CursorPaginator<T>> {
    const size = perPage ?? this.defaultPerPage()
    const current = cursor instanceof Cursor ? cursor : cursor === undefined ? CursorPaginator.resolveCurrentCursor(cursorName) : Cursor.fromEncoded(cursor)
    const query = this.privateCopy().withColumns(columns)
    const orders = query.ordersForCursor(current?.pointsToPreviousItems() ?? false)
    if (current) query.whereCursor(current, orders, 0)
    const items = await query.limit(size + 1).runSelect()
    return new CursorPaginator(this.newCollection(items), size, current, {
      path: AbstractPaginator.resolveCurrentPath(),
      cursorName,
      parameters: orders.map((order) => String(order.column)),
    })
  }

  /**
   * Runs the query page by page and passes each chunk to callback. Return false to stop. Needs an orderBy, so that
   * pages don't overlap. Don't update the ordered column inside the callback; use chunkById() for that.
   */
  async chunk(count: number, callback: (results: Collection<T>, page: number) => unknown): Promise<boolean> {
    this.enforceOrderBy()
    for (let page = 1; ; page++) {
      const results = await this.clone().forPage(page, count).runSelect()
      if (!results.length) return true
      if ((await callback(this.newCollection(results), page)) === false) return false
      if (results.length < count) return true
    }
  }

  /** Chunks by comparing the key (where id > last id), so it is safe to update or delete rows inside the callback. */
  async chunkById(
    count: number,
    callback: (results: Collection<T>, page: number) => unknown,
    column?: string,
    alias?: string,
  ): Promise<boolean> {
    const key = column ?? this.defaultKeyName()
    const aliasName = alias ?? columnKey(key)
    let lastId: unknown
    for (let page = 1; ; page++) {
      const results = await this.clone().forPageAfterId(count, lastId, key).runSelect()
      if (!results.length) return true
      if ((await callback(this.newCollection(results), page)) === false) return false
      if (results.length < count) return true
      lastId = keyOf(results.at(-1), aliasName)
    }
  }

  /** Calls callback for every row, fetching `count` rows per query. Return false to stop. */
  async each(callback: (item: T, index: number) => unknown, count = 1000): Promise<boolean> {
    return this.chunk(count, async (results) => {
      for (const [index, item] of results.all().entries()) {
        if ((await callback(item, index)) === false) return false
      }
      return true
    })
  }

  /** A LazyCollection that runs one query per chunk as it is iterated: for await (const user of query.lazy()). */
  lazy(chunkSize = 1000): LazyCollection<T> {
    if (chunkSize < 1) throw new LogicError('The chunk size should be at least 1')
    this.enforceOrderBy()
    const query = this.clone()
    return LazyCollection.make(() => chunksOf(query, chunkSize))
  }

  /** Like lazy(), but pages by key, so rows can be updated while iterating. */
  lazyById(chunkSize = 1000, column?: string, alias?: string): LazyCollection<T> {
    if (chunkSize < 1) throw new LogicError('The chunk size should be at least 1')
    const key = column ?? this.defaultKeyName()
    const query = this.clone()
    return LazyCollection.make(() => chunksById(query, chunkSize, key, alias ?? columnKey(key)))
  }

  /** where column > lastId order by column limit perPage (existing orders on the column are replaced). */
  forPageAfterId(perPage = 15, lastId?: unknown, column = 'id'): this {
    this.orders = this.orders.filter((order) => 'raw' in order || order.column !== column)
    if (lastId !== undefined && lastId !== null) this.where(column, '>', lastId)
    return this.orderBy(column, 'asc').limit(perPage)
  }

  /** chunk() and lazy() need a stable order. Eloquent orders by the primary key instead of throwing. */
  protected enforceOrderBy(): void {
    if (!this.orders.length) throw new LogicError('You must specify an orderBy clause when using this function.')
  }

  /** The key chunkById()/lazyById() use by default. Eloquent uses the model's key. */
  protected defaultKeyName(): string {
    return 'id'
  }

  /** The page size when none is given. Eloquent uses the model's perPage. */
  protected defaultPerPage(): number {
    return 15
  }

  /** Laravel's get($columns): only applies when no columns were selected yet. */
  private withColumns(columns: ColumnRef[]): this {
    if (!this.columns.length && !(columns.length === 1 && columns[0] === '*')) this.select(...columns)
    return this
  }

  /**
   * The column orders cursor pagination compares on; reversed (in the query too) when paging backwards. A list of its
   * own: the global scopes run later on this same copy, and an orderBy() of theirs isn't one of the cursor's columns.
   */
  private ordersForCursor(reverse: boolean): Array<{ column: ColumnRef; direction: Direction }> {
    this.enforceOrderBy()
    if (this.orders.some((order) => 'raw' in order)) throw new LogicError('cursorPaginate() only supports column orders, not orderByRaw() or inRandomOrder().')
    const orders = this.orders as Array<{ column: ColumnRef; direction: Direction }>
    if (reverse) this.orders = orders.map((order) => ({ column: order.column, direction: order.direction === 'asc' ? 'desc' : 'asc' }))
    return [...(this.orders as Array<{ column: ColumnRef; direction: Direction }>)]
  }

  /** (a > ?) or (a = ? and (b > ? or (b = ? and …))), Laravel's cursor conditions. */
  private whereCursor(cursor: Cursor, orders: Array<{ column: ColumnRef; direction: Direction }>, index: number): void {
    const { column, direction } = orders[index]!
    this.where((query) => {
      query.where(column, direction === 'asc' ? '>' : '<', cursor.parameter(String(column)))
      if (index < orders.length - 1) {
        query.orWhere((next) => {
          next.where(column, '=', cursor.parameter(String(column)))
          next.whereCursor(cursor, orders, index + 1)
        })
      }
    })
  }

  // ---------------------------------------------------------------- helpers

  /** The compiled SQL (placeholders included), for debugging and tests. */
  toSql(): string {
    return this.connection.compile(this.grammar.compileSelect(this)).sql
  }

  getBindings(): unknown[] {
    return [...this.connection.compile(this.grammar.compileSelect(this)).parameters]
  }

  /** A copy of this query that only the calling method holds (see privateCopies). */
  protected privateCopy(): this {
    const copy = this.clone() as this
    privateCopies.add(copy)
    return copy
  }

  /** This query when a method copied it for itself, else a copy, for a method about to change what it runs. */
  protected copyForRun(): this {
    return privateCopies.has(this) ? this : (this.clone() as this)
  }

  clone(): Builder<T> {
    const copy = Object.create(Object.getPrototypeOf(this) as object) as Builder<T>
    Object.assign(copy, this)
    copy.columns = [...this.columns]
    copy.joins = [...this.joins]
    copy.wheres = [...this.wheres]
    copy.groups = [...this.groups]
    copy.havings = [...this.havings]
    copy.orders = [...this.orders]
    return copy
  }

  /** A fresh builder on the same connection and table (for nested where groups). */
  newQuery(): Builder<Row> {
    return new Builder<Row>(this.connection, this.fromTable)
  }

  requireTable(): string | Expression {
    if (this.fromTable === undefined) throw new LogicError('No table was given: use DB.table(name) or query.from(name).')
    return this.fromTable
  }

  private subQuery(callback: NestedCallback<Builder<Row>>): Builder<Row> {
    const query = new Builder<Row>(this.connection)
    callback(query)
    return query
  }

  private addNested(callback: NestedCallback<Builder<T>>, boolean: WhereBoolean, not = false): this {
    const query = this.newQuery() as unknown as Builder<T>
    callback(query)
    return this.addNestedWhereQuery(query as Builder<unknown>, boolean, not)
  }

  private addWhere(boolean: WhereBoolean, args: unknown[]): this {
    const [column, operatorOrValue, maybeValue] = args
    if (typeof column === 'function') return this.addNested(column as NestedCallback<Builder<T>>, boolean)
    if (isRow(column)) {
      return this.addNested((query) => {
        for (const [key, value] of Object.entries(column)) query.where(key, value)
      }, boolean)
    }
    const [operator, value] = args.length === 2 ? ['=', operatorOrValue] : [String(operatorOrValue).toLowerCase(), maybeValue]
    const ref = column as ColumnRef
    if (operator === 'in' || operator === 'not in') {
      this.wheres.push({ type: 'in', column: ref, values: value as unknown[], not: operator === 'not in', boolean })
      return this
    }
    if (value === null || value === undefined) {
      if (operator === '=') return this.pushNull(ref, false, boolean)
      if (operator === '!=' || operator === '<>') return this.pushNull(ref, true, boolean)
    }
    this.grammar.operator(operator)
    this.wheres.push({ type: 'basic', column: ref, operator, value, boolean })
    return this
  }

  /** Laravel's addDateBasedWhere(): one value means '='; the operator is checked against the whitelist. */
  private addDateBasedWhere(part: DatePart, column: ColumnRef, args: DateWhereArgs, boolean: WhereBoolean): this {
    const [operator, value] = args.length === 1 ? ['=', args[0]] : [args[0].toLowerCase(), args[1]]
    this.grammar.operator(operator)
    this.wheres.push({ type: 'date', part, column, operator, value: dateWhereValue(part, value), boolean })
    return this
  }

  private pushNull(column: ColumnRef, not: boolean, boolean: WhereBoolean): this {
    this.wheres.push({ type: 'null', column, not, boolean })
    return this
  }
}

export type JoinType = 'inner' | 'left' | 'right' | 'cross'

/** The `on …` part of a join. `where()` on a join binds a value; `on()` compares columns. */
export class JoinClause extends Builder<Row> {
  constructor(
    parent: Builder<unknown>,
    readonly joinType: JoinType,
    readonly table: string | Expression,
  ) {
    super(parent.connection)
  }

  on(first: ColumnRef, operator: string, second?: ColumnRef, boolean: WhereBoolean = 'and'): this {
    return this.whereColumn(first, operator, second, boolean)
  }

  orOn(first: ColumnRef, operator: string, second?: ColumnRef): this {
    return this.on(first, operator, second, 'or')
  }
}
