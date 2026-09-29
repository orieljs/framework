import type { DatabaseConnection, DatabaseManager, DriverName, Operator, QueryBuilder, Row } from '@orieljs/contracts'

// Deliberately does NOT `implements Partial<QueryBuilder<T>>`: QueryBuilder's `where()` returns `QueryBuilder<T>`,
// and this fake only ever needs to return itself, so trying to satisfy the full interface here just produces
// TS2416/TS2344 for no benefit (A2). `table()` below casts once at the boundary instead — the only place a real
// QueryBuilder<T> is promised to a caller.
// No generic parameter: nothing in the class body needs T (see table() below, which only needs it for the outer
// cast), and an unused type parameter here would trip `@typescript-eslint/no-unused-vars` under --max-warnings 0.
class FakeQueryBuilder {
  private filters: Array<(row: Row) => boolean> = []

  constructor(
    private readonly rows: Row[],
    private readonly log: Array<[string, Operator, unknown]>,
  ) {}

  where(column: string, operatorOrValue: unknown, maybeValue?: unknown): this {
    const [operator, value]: [Operator, unknown] =
      maybeValue === undefined ? ['=', operatorOrValue] : [operatorOrValue as Operator, maybeValue]
    this.log.push([column, operator, value])
    this.filters.push((row) => {
      // String-rule parameters (e.g. "1" from "unique:table,column,except,idColumn") are always strings, even
      // when the matching column stores a number, so this compares loosely (like a real SQL driver coercing a
      // bound parameter against its column type) rather than strictly — strict equality would wrongly treat id
      // `1` and the string `'1'` as different values and defeat the `except` exclusion (Review Focus #2).
      const actual = row[column]
      if (operator === '=') return String(actual) === String(value)
      if (operator === '!=' || operator === '<>') return String(actual) !== String(value)
      return false
    })
    return this
  }

  async exists(): Promise<boolean> {
    return this.rows.some((row) => this.filters.every((f) => f(row)))
  }
}

// Also deliberately stays `Partial<DatabaseManager>` (A2 confirms this is fine, unlike the fakes in other Wave 1
// plans that assert the full contract): Validation's rules only ever call `connection().table(t).where(...).exists()`,
// so `beginTransaction`/`commit`/`rollBack`/`transactionLevel` (Database CCR-1) have no caller here and are omitted.
export class FakeDatabase implements Partial<DatabaseManager> {
  private tables = new Map<string, Row[]>()
  /** Every where(column, operator, value) any query built, in order, so tests can assert the query shape. */
  readonly wheres: Array<[string, Operator, unknown]> = []

  constructor(seed: Record<string, Row[]> = {}) {
    for (const [table, rows] of Object.entries(seed)) this.tables.set(table, rows)
  }

  getName(): string {
    return 'fake'
  }

  getDriverName(): DriverName {
    return 'sqlite'
  }

  table<T = Row>(table: string): QueryBuilder<T> {
    return new FakeQueryBuilder(this.tables.get(table) ?? [], this.wheres) as unknown as QueryBuilder<T>
  }

  connection(): DatabaseConnection {
    return this as unknown as DatabaseConnection
  }
}
