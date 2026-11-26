import type { DatabaseConnection, DatabaseManager, DriverName, Enumerable, Operator, QueryBuilder, Row } from '@orieljs/contracts'
import { collect } from '@orieljs/collections'

/** SQL-style equality: '1' matches 1 (ids from cookies and URLs are strings). */
const same = (actual: unknown, expected: unknown): boolean =>
  actual === expected || (actual !== null && actual !== undefined && expected !== null && expected !== undefined && String(actual) === String(expected))

function compare(actual: unknown, operator: Operator, expected: unknown): boolean {
  switch (operator) {
    case '=':
      return same(actual, expected)
    case '!=':
    case '<>':
      return !same(actual, expected)
    case '<':
      return (actual as number) < (expected as number)
    case '<=':
      return (actual as number) <= (expected as number)
    case '>':
      return (actual as number) > (expected as number)
    case '>=':
      return (actual as number) >= (expected as number)
    case 'in':
      return Array.isArray(expected) && expected.some((value) => same(actual, value))
    case 'not in':
      return Array.isArray(expected) && !expected.some((value) => same(actual, value))
    default:
      throw new Error(`FakeQuery does not support [${operator}]`)
  }
}

/** An in-memory QueryBuilder with just enough behaviour for the Session and Auth tests. */
class FakeQuery implements QueryBuilder<Row> {
  #filters: Array<(row: Row) => boolean> = []
  #limit: number | undefined

  constructor(private readonly db: FakeDatabase, private readonly name: string) {}

  get #rows(): Row[] {
    return this.db.rows(this.name)
  }

  select(): this { return this }
  where(column: string | Row, operator?: unknown, value?: unknown): this {
    if (typeof column === 'object') {
      for (const [key, expected] of Object.entries(column)) this.#filters.push((row) => same(row[key], expected))
      return this
    }
    const [op, expected] = value === undefined ? (['=', operator] as const) : ([operator as Operator, value] as const)
    this.#filters.push((row) => compare(row[column], op, expected))
    return this
  }
  orWhere(): this { throw new Error('FakeQuery does not support orWhere') }
  whereIn(column: string, values: readonly unknown[]): this { this.#filters.push((row) => values.some((value) => same(row[column], value))); return this }
  whereNotIn(column: string, values: readonly unknown[]): this { this.#filters.push((row) => !values.some((value) => same(row[column], value))); return this }
  whereNull(column: string): this { this.#filters.push((row) => row[column] === null || row[column] === undefined); return this }
  whereNotNull(column: string): this { this.#filters.push((row) => row[column] !== null && row[column] !== undefined); return this }
  orderBy(): this { return this }
  limit(count: number): this { this.#limit = count; return this }
  offset(): this { return this }
  lockForUpdate(): this { return this }

  #matching(): Row[] {
    const rows = this.#rows.filter((row) => this.#filters.every((filter) => filter(row)))
    return this.#limit === undefined ? rows : rows.slice(0, this.#limit)
  }

  async get(): Promise<Enumerable<Row>> { return collect(this.#matching().map((row) => ({ ...row }))) }
  async first(): Promise<Row | undefined> { const row = this.#matching()[0]; return row === undefined ? undefined : { ...row } }
  async find(id: unknown): Promise<Row | undefined> { return this.where('id', id).first() }
  async value<V>(column: string): Promise<V | undefined> { return (await this.first())?.[column] as V | undefined }
  async pluck<V>(column: string): Promise<Enumerable<V>> { return collect(this.#matching().map((row) => row[column] as V)) }
  async count(): Promise<number> { return this.#matching().length }
  async exists(): Promise<boolean> { return this.#matching().length > 0 }
  async insert(values: Row | Row[]): Promise<void> {
    for (const row of Array.isArray(values) ? values : [values]) {
      const key = this.db.primaryKeys[this.name]
      if (key !== undefined && this.#rows.some((existing) => same(existing[key], row[key]))) {
        throw new Error(`Duplicate entry for ${this.name}.${key}`)
      }
      this.#rows.push({ ...row })
    }
  }
  async insertOrIgnore(): Promise<number> { throw new Error('FakeQuery does not support insertOrIgnore') }
  async insertGetId(values: Row): Promise<number> {
    const id = (this.db.sequences[this.name] = (this.db.sequences[this.name] ?? 0) + 1)
    await this.insert({ id, ...values })
    return id
  }
  async update(values: Row): Promise<number> {
    const rows = this.#matching()
    for (const row of rows) Object.assign(row, values)
    return rows.length
  }
  async upsert(): Promise<number> { throw new Error('FakeQuery does not support upsert') }
  async increment(column: string, amount = 1): Promise<number> {
    const rows = this.#matching()
    for (const row of rows) row[column] = Number(row[column] ?? 0) + amount
    return rows.length
  }
  async decrement(column: string, amount = 1): Promise<number> { return this.increment(column, -amount) }
  async delete(): Promise<number> {
    const doomed = new Set(this.#matching())
    const kept = this.#rows.filter((row) => !doomed.has(row))
    this.db.tables[this.name] = kept
    return doomed.size
  }
}

/** A fake DatabaseManager (and connection) over in-memory tables. `primaryKeys` makes insert() reject duplicates. */
export class FakeDatabase implements DatabaseManager {
  tables: Record<string, Row[]> = {}
  primaryKeys: Record<string, string> = { sessions: 'id', password_reset_tokens: 'email' }
  /** Auto-increment counters, per table. */
  sequences: Record<string, number> = {}

  rows(table: string): Row[] {
    return (this.tables[table] ??= [])
  }

  connection(): DatabaseConnection { return this }
  async disconnect(): Promise<void> {}
  async disconnectAll(): Promise<void> {}
  getName(): string { return 'fake' }
  getDriverName(): DriverName { return 'sqlite' }
  table<T = Row>(table: string): QueryBuilder<T> { return new FakeQuery(this, table) as unknown as QueryBuilder<T> }
  async select<T = Row>(): Promise<T[]> { return [] }
  async statement(): Promise<void> {}
  async transaction<R>(fn: (connection: DatabaseConnection) => Promise<R>): Promise<R> { return fn(this) }
  async beginTransaction(): Promise<void> {}
  async commit(): Promise<void> {}
  async rollBack(): Promise<void> {}
  transactionLevel(): number { return 0 }
  async afterCommit(callback: () => unknown): Promise<void> { await callback() }
}
