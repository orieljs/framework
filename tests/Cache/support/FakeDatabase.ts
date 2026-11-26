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

function matches(actual: unknown, operator: Operator, expected: unknown): boolean {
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
    case 'ilike': {
      const pattern = String(expected).replace(/%/g, '.*')
      return new RegExp(`^${pattern}$`, operator === 'ilike' ? 'i' : '').test(String(actual))
    }
    case 'in':
      return Array.isArray(expected) && expected.includes(actual)
    case 'not in':
      return Array.isArray(expected) && !expected.includes(actual)
    default:
      return false
  }
}

interface TransactionState {
  aborted: boolean
  /** Whether a savepoint is open: two at once on one session would undo each other's work. */
  savepoint?: boolean
}

// Implemented concretely against `Row`, not generically over `T`: the contract's `table<T = Row>` is a call-site
// cast (like Laravel's own untyped query builder), not something a plain object literal fake can honour for an
// arbitrary `T` while still indexing columns by name. `table()` below casts the concrete result to `QueryBuilder<T>`.
export class FakeQueryBuilder implements QueryBuilder<Row> {
  private filters: Array<(row: Row) => boolean> = []

  constructor(
    private readonly rows: Row[],
    private readonly tx?: TransactionState,
  ) {}

  /**
   * Models Postgres: once a statement inside a transaction fails (e.g. a unique-constraint violation), every
   * later statement in that transaction fails with 25P02 until it ends, even if the caller caught the error.
   */
  private async run<R>(statement: () => R): Promise<R> {
    if (this.tx?.aborted) {
      throw new Error('current transaction is aborted, commands ignored until end of transaction block')
    }
    try {
      return statement()
    } catch (error) {
      if (this.tx) this.tx.aborted = true
      throw error
    }
  }

  select(): this {
    return this
  }

  where(a: string | Row, b?: unknown, c?: unknown): this {
    if (typeof a === 'object') {
      for (const [col, val] of Object.entries(a)) this.filters.push((row) => row[col] === val)
      return this
    }
    const [operator, val]: [Operator, unknown] = c === undefined ? ['=', b] : [b as Operator, c]
    this.filters.push((row) => matches(row[a], operator, val))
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

  orderBy(): this {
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
    return this.rows.filter((row) => this.filters.every((f) => f(row)))
  }

  async get(): Promise<Enumerable<Row>> {
    return this.run(() => collect(this.matching()))
  }

  async first(): Promise<Row | undefined> {
    return this.run(() => this.matching()[0])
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
    return this.run(() => this.insertNow(values))
  }

  /** Like Postgres's `on conflict do nothing`: a duplicate key is skipped, nothing fails, the transaction stays usable. */
  async insertOrIgnore(values: Row | Row[]): Promise<number> {
    return this.run(() => {
      let inserted = 0
      for (const v of Array.isArray(values) ? values : [values]) {
        if (typeof v.key === 'string' && this.rows.some((r) => r.key === v.key)) continue
        this.insertNow(v)
        inserted++
      }
      return inserted
    })
  }

  private insertNow(values: Row | Row[]): void {
    for (const v of Array.isArray(values) ? values : [values]) {
      // Both `cache` and `cache_locks` (the only tables this fake backs) declare `key` as a primary key
      // (`t.string('key').primary()`), so simulate the real unique-constraint violation a concurrent insert
      // would hit (see the DatabaseStore.add()/DatabaseLock.acquire() race tests, B10).
      if (typeof v.key === 'string' && this.rows.some((r) => r.key === v.key)) {
        throw new Error('UNIQUE constraint failed: key')
      }
      this.rows.push({ ...v })
    }
  }

  async insertGetId(): Promise<number> {
    throw new Error('insertGetId is not used by the Cache database store')
  }

  async update(values: Row): Promise<number> {
    return this.run(() => {
      const rows = this.matching()
      for (const row of rows) Object.assign(row, values)
      return rows.length
    })
  }

  async upsert(values: Row | Row[], uniqueBy: string[]): Promise<number> {
    return this.run(() => {
      let count = 0
      for (const value of Array.isArray(values) ? values : [values]) {
        const existing = this.rows.find((r) => uniqueBy.every((k) => r[k] === value[k]))
        if (existing) Object.assign(existing, value)
        else this.rows.push({ ...value })
        count++
      }
      return count
    })
  }

  async increment(column: string, amount = 1): Promise<number> {
    const rows = this.matching()
    for (const row of rows) row[column] = (Number(row[column]) || 0) + amount
    return rows.length
  }

  async decrement(column: string, amount = 1): Promise<number> {
    return this.increment(column, -amount)
  }

  async delete(): Promise<number> {
    return this.run(() => {
      const toDelete = new Set(this.matching())
      const before = this.rows.length
      const remaining = this.rows.filter((r) => !toDelete.has(r))
      this.rows.length = 0
      this.rows.push(...remaining)
      return before - remaining.length
    })
  }
}

export class FakeConnection implements DatabaseConnection {
  constructor(
    private readonly tables: Map<string, Row[]>,
    private readonly tx?: TransactionState,
  ) {}

  getName(): string {
    return 'fake'
  }

  getDriverName(): DriverName {
    return 'sqlite'
  }

  // The contract is `table<T = Row>`, a call-site cast, not a constraint FakeQueryBuilder can honour generically
  // (see the comment on FakeQueryBuilder above) — build the concrete Row-typed builder and cast once here.
  table<T = Row>(name: string): QueryBuilder<T> {
    if (!this.tables.has(name)) this.tables.set(name, [])
    return new FakeQueryBuilder(this.tables.get(name)!, this.tx) as unknown as QueryBuilder<T>
  }

  async select<T = Row>(_sql: string, _bindings?: readonly unknown[]): Promise<T[]> {
    return []
  }

  async statement(_sql: string, _bindings?: readonly unknown[]): Promise<void> {}

  // Each transaction gets its own connection sharing the tables but tracking whether a statement has failed
  // (see FakeQueryBuilder.run). Writes are not rolled back: nothing in these tests depends on that.
  async transaction<R>(fn: (connection: DatabaseConnection) => Promise<R>): Promise<R> {
    if (!this.tx) return fn(new FakeConnection(this.tables, { aborted: false }))
    // Nested: a savepoint. A failure rolls back to it, so the outer transaction is usable again (as on Postgres).
    if (this.tx.savepoint) {
      // The shared session is corrupted: nothing on it works any more.
      this.tx.aborted = true
      throw new Error('two savepoints are open at once on one connection')
    }
    const aborted = this.tx.aborted
    this.tx.savepoint = true
    try {
      return await fn(this)
    } catch (error) {
      this.tx.aborted = aborted
      throw error
    } finally {
      this.tx.savepoint = false
    }
  }

  // Test-only stubs: Cache never uses nested/held-open transactions (only `transaction(fn)`), but implementing
  // DatabaseConnection now requires these (Database CCR-1, commit 96d497f).
  async beginTransaction(): Promise<void> {}
  async commit(): Promise<void> {}
  async rollBack(): Promise<void> {}
  transactionLevel(): number {
    return this.tx ? 1 : 0
  }

  async afterCommit(callback: () => unknown): Promise<void> {
    await callback()
  }
}

/** A minimal in-memory DatabaseManager, local to Cache's own tests (never imports @orieljs/database). */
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
