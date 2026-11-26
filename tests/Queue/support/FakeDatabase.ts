import { collect } from '@orieljs/support'
import type { DatabaseConnection, DatabaseManager, DriverName, Enumerable, Operator, QueryBuilder, Row } from '@orieljs/contracts'

/** Yields to the event loop, so concurrent callers interleave like they would against a real database. */
const tick = () => new Promise<void>((resolve) => setImmediate(resolve))

/** SQL semantics: any comparison with NULL is false. */
function matches(actual: unknown, operator: Operator, expected: unknown): boolean {
  if (operator === 'in') return Array.isArray(expected) && expected.includes(actual)
  if (operator === 'not in') return Array.isArray(expected) && !expected.includes(actual)
  if (actual === null || actual === undefined || expected === null || expected === undefined) return false
  switch (operator) {
    case '=':
      return actual === expected
    case '!=':
    case '<>':
      return actual !== expected
    case '<':
      return (actual as number) < (expected as number)
    case '<=':
      return (actual as number) <= (expected as number)
    case '>':
      return (actual as number) > (expected as number)
    case '>=':
      return (actual as number) >= (expected as number)
    case 'like':
    case 'ilike':
    case 'not like': {
      const pattern = new RegExp(`^${String(expected).replace(/%/g, '.*')}$`, operator === 'ilike' ? 'i' : '')
      return operator === 'not like' ? !pattern.test(String(actual)) : pattern.test(String(actual))
    }
  }
}

interface Table {
  rows: Row[]
  nextId: number
}

type Predicate = (row: Row) => boolean

class FakeQueryBuilder<T = Row> implements QueryBuilder<T> {
  private groups: Predicate[][] = [[]]
  private orders: Array<[string, 'asc' | 'desc']> = []
  private limitCount: number | undefined
  private offsetCount = 0

  constructor(
    private readonly table: Table,
    private readonly db: FakeDatabaseManager,
  ) {}

  private add(predicate: Predicate, or = false): this {
    if (or) this.groups.push([predicate])
    else this.groups.at(-1)!.push(predicate)
    return this
  }

  private predicate(a: string | Row, b?: unknown, c?: unknown): Predicate {
    if (typeof a === 'object') return (row) => Object.entries(a).every(([column, value]) => matches(row[column], '=', value))
    const [operator, value]: [Operator, unknown] = c === undefined ? ['=', b] : [b as Operator, c]
    return (row) => matches(row[a], operator, value)
  }

  select(): this {
    return this
  }
  where(a: string | Row, b?: unknown, c?: unknown): this {
    return this.add(this.predicate(a, b, c))
  }
  orWhere(a: string, b?: unknown, c?: unknown): this {
    return this.add(this.predicate(a, b, c), true)
  }
  whereIn(column: string, values: readonly unknown[]): this {
    return this.add((row) => values.includes(row[column]))
  }
  whereNotIn(column: string, values: readonly unknown[]): this {
    return this.add((row) => row[column] !== null && row[column] !== undefined && !values.includes(row[column]))
  }
  whereNull(column: string): this {
    return this.add((row) => row[column] === null || row[column] === undefined)
  }
  whereNotNull(column: string): this {
    return this.add((row) => row[column] !== null && row[column] !== undefined)
  }
  orderBy(column: string, direction: 'asc' | 'desc' = 'asc'): this {
    this.orders.push([column, direction])
    return this
  }
  limit(count: number): this {
    this.limitCount = count
    return this
  }
  offset(count: number): this {
    this.offsetCount = count
    return this
  }
  lockForUpdate(): this {
    this.db.locksTaken++
    return this
  }

  private matching(): Row[] {
    const rows = this.table.rows.filter((row) => this.groups.some((group) => group.every((predicate) => predicate(row))))
    for (const [column, direction] of [...this.orders].reverse()) {
      rows.sort((x, y) => {
        const a = x[column] as number | string
        const b = y[column] as number | string
        return (a < b ? -1 : a > b ? 1 : 0) * (direction === 'asc' ? 1 : -1)
      })
    }
    return rows.slice(this.offsetCount, this.limitCount === undefined ? undefined : this.offsetCount + this.limitCount)
  }

  private copy(row: Row | undefined): T | undefined {
    return row === undefined ? undefined : ({ ...row } as T)
  }

  async get(): Promise<Enumerable<T>> {
    await tick()
    return collect(this.matching().map((row) => ({ ...row }) as T))
  }
  async first(): Promise<T | undefined> {
    await tick()
    return this.copy(this.matching()[0])
  }
  async find(id: unknown): Promise<T | undefined> {
    await tick()
    return this.copy(this.table.rows.find((row) => row.id === id))
  }
  async value<V = unknown>(column: string): Promise<V | undefined> {
    return (await this.first()) === undefined ? undefined : (this.matching()[0]![column] as V)
  }
  async pluck<V = unknown>(column: string): Promise<Enumerable<V>> {
    await tick()
    return collect(this.matching().map((row) => row[column] as V))
  }
  async count(): Promise<number> {
    await tick()
    return this.matching().length
  }
  async exists(): Promise<boolean> {
    return (await this.count()) > 0
  }
  async insert(values: Row | Row[]): Promise<void> {
    await tick()
    for (const value of Array.isArray(values) ? values : [values]) this.table.rows.push({ id: this.table.nextId++, ...value })
  }
  async insertOrIgnore(): Promise<number> {
    throw new Error('insertOrIgnore is not used by Queue')
  }
  async insertGetId(values: Row, keyName = 'id'): Promise<number> {
    await tick()
    const id = this.table.nextId++
    this.table.rows.push({ ...values, [keyName]: id })
    return id
  }
  async update(values: Row): Promise<number> {
    await tick()
    const rows = this.matching()
    for (const row of rows) Object.assign(row, values)
    return rows.length
  }
  async upsert(): Promise<number> {
    throw new Error('upsert is not used by the queue')
  }
  async increment(column: string, amount = 1, extra: Row = {}): Promise<number> {
    await tick()
    const rows = this.matching()
    for (const row of rows) Object.assign(row, extra, { [column]: Number(row[column] ?? 0) + amount })
    return rows.length
  }
  async decrement(column: string, amount = 1, extra: Row = {}): Promise<number> {
    return this.increment(column, -amount, extra)
  }
  async delete(): Promise<number> {
    await tick()
    const doomed = new Set(this.matching())
    const before = this.table.rows.length
    this.table.rows.splice(0, this.table.rows.length, ...this.table.rows.filter((row) => !doomed.has(row)))
    return before - this.table.rows.length
  }
}

/** A minimal in-memory DatabaseManager for Queue/Bus tests (never imports @orieljs/database). One connection. */
export class FakeDatabaseManager implements DatabaseManager {
  readonly tables = new Map<string, Table>()
  readonly connectionsUsed: Array<string | undefined> = []
  transactions = 0
  locksTaken = 0

  rows(table: string): Row[] {
    return this.tableNamed(table).rows
  }

  private tableNamed(name: string): Table {
    let table = this.tables.get(name)
    if (!table) this.tables.set(name, (table = { rows: [], nextId: 1 }))
    return table
  }

  connection(name?: string): DatabaseConnection {
    this.connectionsUsed.push(name)
    return this
  }
  async disconnect(): Promise<void> {}
  async disconnectAll(): Promise<void> {}
  getName(): string {
    return 'fake'
  }
  getDriverName(): DriverName {
    return 'sqlite'
  }
  table<T = Row>(name: string): QueryBuilder<T> {
    return new FakeQueryBuilder<T>(this.tableNamed(name), this)
  }
  async select<T = Row>(): Promise<T[]> {
    return []
  }
  async statement(): Promise<void> {}
  async transaction<R>(fn: (connection: DatabaseConnection) => Promise<R>): Promise<R> {
    this.transactions++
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
