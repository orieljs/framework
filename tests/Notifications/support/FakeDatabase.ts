import { collect } from '@orieljs/support'
import type {
  DatabaseConnection,
  DatabaseManager,
  DriverName,
  Enumerable,
  Operator,
  QueryBuilder,
  Row,
} from '@orieljs/contracts'

/** Works on plain rows; `table<T>()` below casts it to `QueryBuilder<T>` once (the contract's T is unconstrained). */
class FakeQueryBuilder implements QueryBuilder<Row> {
  private filters: Array<(row: Row) => boolean> = []
  private sort?: { column: string; direction: 'asc' | 'desc' }

  constructor(private readonly rows: Row[]) {}

  select(): this {
    return this
  }

  where(a: string | Row, b?: unknown, c?: unknown): this {
    if (typeof a === 'object') {
      for (const [col, val] of Object.entries(a)) this.filters.push((row) => row[col] === val)
      return this
    }
    if (c === undefined) {
      this.filters.push((row) => row[a] === b)
    } else {
      const operator = b as Operator
      this.filters.push((row) => matches(row[a], operator, c))
    }
    return this
  }

  orWhere(a: string | Row, b?: unknown, c?: unknown): this {
    return this.where(a as string, b, c)
  }

  whereIn(column: string, values: readonly unknown[]): this {
    this.filters.push((row) => values.includes(row[column]))
    return this
  }

  whereNotIn(column: string, values: readonly unknown[]): this {
    this.filters.push((row) => !values.includes(row[column]))
    return this
  }

  whereNull(column: string): this {
    this.filters.push((row) => row[column] == null)
    return this
  }

  whereNotNull(column: string): this {
    this.filters.push((row) => row[column] != null)
    return this
  }

  orderBy(column: string, direction: 'asc' | 'desc' = 'asc'): this {
    this.sort = { column, direction }
    return this
  }

  limit(): this {
    return this
  }

  offset(): this {
    return this
  }

  lockForUpdate(): this {
    return this
  }

  private matching(): Row[] {
    const rows = this.rows.filter((row) => this.filters.every((f) => f(row)))
    if (!this.sort) return rows
    const { column, direction } = this.sort
    const sorted = [...rows].sort((a, b) => (a[column] as string) < (b[column] as string) ? -1 : 1)
    return direction === 'desc' ? sorted.reverse() : sorted
  }

  async get(): Promise<Enumerable<Row>> {
    return collect(this.matching())
  }

  async first(): Promise<Row | undefined> {
    return this.matching()[0]
  }

  async find(id: unknown): Promise<Row | undefined> {
    return this.rows.find((r) => r.id === id)
  }

  async value<V = unknown>(column: string): Promise<V | undefined> {
    return this.matching()[0]?.[column] as V | undefined
  }

  async pluck<V = unknown>(column: string): Promise<Enumerable<V>> {
    return collect(this.matching().map((r) => r[column] as V))
  }

  async count(): Promise<number> {
    return this.matching().length
  }

  async exists(): Promise<boolean> {
    return this.matching().length > 0
  }

  async insert(values: Row | Row[]): Promise<void> {
    for (const v of Array.isArray(values) ? values : [values]) this.rows.push({ ...v })
  }

  async insertOrIgnore(): Promise<number> {
    throw new Error('insertOrIgnore is not used by Notifications')
  }

  async insertGetId(): Promise<number> {
    throw new Error('insertGetId is not used by Notifications')
  }

  async update(values: Row): Promise<number> {
    const rows = this.matching()
    for (const row of rows) Object.assign(row, values)
    return rows.length
  }

  async upsert(): Promise<number> {
    throw new Error('upsert is not used by Notifications')
  }

  async increment(): Promise<number> {
    throw new Error('increment is not used by Notifications')
  }

  async decrement(): Promise<number> {
    throw new Error('decrement is not used by Notifications')
  }

  async delete(): Promise<number> {
    throw new Error('delete is not used by Notifications')
  }
}

function matches(actual: unknown, operator: Operator, expected: unknown): boolean {
  switch (operator) {
    case '=':
      return actual === expected
    case '!=':
    case '<>':
      return actual !== expected
    default:
      return false
  }
}

class FakeConnection implements DatabaseConnection {
  constructor(private readonly tables: Map<string, Row[]>) {}
  getName(): string {
    return 'fake'
  }
  getDriverName(): DriverName {
    return 'sqlite'
  }
  table<T = Row>(name: string): QueryBuilder<T> {
    let rows = this.tables.get(name)
    if (!rows) {
      rows = []
      this.tables.set(name, rows)
    }
    return new FakeQueryBuilder(rows) as unknown as QueryBuilder<T>
  }
  async select<T = Row>(_sql: string, _bindings?: readonly unknown[]): Promise<T[]> {
    return []
  }
  async statement(_sql: string, _bindings?: readonly unknown[]): Promise<void> {}
  async transaction<R>(fn: (connection: DatabaseConnection) => Promise<R>): Promise<R> {
    return fn(this)
  }
  async beginTransaction(): Promise<void> {}
  async commit(): Promise<void> {}
  async rollBack(): Promise<void> {}
  transactionLevel(): number {
    return 0
  }

  async afterCommit(callback: () => unknown): Promise<void> {
    await callback()
  }
}

/** A minimal in-memory DatabaseManager, local to Notifications' own tests (never imports @orieljs/database). */
export class FakeDatabaseManager implements DatabaseManager {
  private readonly tables = new Map<string, Row[]>()
  private readonly connection_ = new FakeConnection(this.tables)

  connection(): DatabaseConnection {
    return this.connection_
  }
  async disconnect(): Promise<void> {}
  async disconnectAll(): Promise<void> {}
  getName(): string {
    return this.connection_.getName()
  }
  getDriverName(): DriverName {
    return this.connection_.getDriverName()
  }
  table<T = Row>(name: string): QueryBuilder<T> {
    return this.connection_.table<T>(name)
  }
  select<T = Row>(sql: string, bindings?: readonly unknown[]): Promise<T[]> {
    return this.connection_.select<T>(sql, bindings)
  }
  statement(sql: string, bindings?: readonly unknown[]): Promise<void> {
    return this.connection_.statement(sql, bindings)
  }
  transaction<R>(fn: (connection: DatabaseConnection) => Promise<R>): Promise<R> {
    return this.connection_.transaction(fn)
  }
  beginTransaction(): Promise<void> {
    return this.connection_.beginTransaction()
  }
  commit(): Promise<void> {
    return this.connection_.commit()
  }
  rollBack(): Promise<void> {
    return this.connection_.rollBack()
  }
  transactionLevel(): number {
    return this.connection_.transactionLevel()
  }

  async afterCommit(callback: () => unknown): Promise<void> {
    await callback()
  }
}
