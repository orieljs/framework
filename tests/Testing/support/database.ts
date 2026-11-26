import type { ClosureCommand, Command, ConsoleKernel, DatabaseConnection, DatabaseManager, DriverName, Enumerable, QueryBuilder, Row } from '@orieljs/contracts'

const enumerable = <T>(items: T[]): Enumerable<T> =>
  ({ all: () => items, count: () => items.length, isEmpty: () => items.length === 0, toArray: () => items, [Symbol.iterator]: () => items[Symbol.iterator]() }) as Enumerable<T>

/** Just enough of QueryBuilder for Testing's assertions: where/whereNull/whereNotNull/select/limit, count/get/insert. */
class MemoryQuery {
  private filters: Array<(row: Row) => boolean> = []
  private columns: string[] = []
  private max = Infinity
  constructor(private readonly rows: Row[]) {}
  where(column: string, value: unknown): this {
    this.filters.push((row) => row[column] === value)
    return this
  }
  whereNull(column: string): this {
    this.filters.push((row) => row[column] === null || row[column] === undefined)
    return this
  }
  whereNotNull(column: string): this {
    this.filters.push((row) => row[column] !== null && row[column] !== undefined)
    return this
  }
  select(...columns: string[]): this {
    this.columns = columns
    return this
  }
  limit(count: number): this {
    this.max = count
    return this
  }
  private matching(): Row[] {
    return this.rows.filter((row) => this.filters.every((filter) => filter(row))).slice(0, this.max)
  }
  async count(): Promise<number> {
    return this.matching().length
  }
  async get(): Promise<Enumerable<Row>> {
    const rows = this.matching()
    return enumerable(this.columns.length === 0 ? rows : rows.map((row) => Object.fromEntries(this.columns.map((c) => [c, row[c]]))))
  }
  async insert(values: Row | Row[]): Promise<void> {
    this.rows.push(...[values].flat())
  }
}

type TransactionControl = Pick<DatabaseConnection, 'beginTransaction' | 'commit' | 'rollBack' | 'transactionLevel'>

/** One named connection over shared in-memory tables, with the contract's transaction control (one snapshot per level). */
export class MemoryConnection implements TransactionControl {
  readonly log: string[] = []
  private snapshots: Array<Record<string, Row[]>> = []
  constructor(readonly name: string, readonly tables: Record<string, Row[]>) {}
  getName(): string { return this.name }
  getDriverName(): DriverName { return 'sqlite' }
  table(table: string): QueryBuilder {
    return new MemoryQuery((this.tables[table] ??= [])) as unknown as QueryBuilder
  }
  async select(): Promise<never[]> { return [] }
  async statement(): Promise<void> {}
  async transaction<R>(fn: (connection: DatabaseConnection) => Promise<R>): Promise<R> {
    return fn(this as unknown as DatabaseConnection)
  }
  async beginTransaction(): Promise<void> {
    this.log.push('begin')
    this.snapshots.push(structuredClone(this.tables))
  }
  async commit(): Promise<void> {
    this.log.push('commit')
    this.snapshots.pop()
  }
  async rollBack(): Promise<void> {
    this.log.push('rollBack')
    const snapshot = this.snapshots.pop()
    if (snapshot === undefined) return
    for (const key of Object.keys(this.tables)) delete this.tables[key]
    Object.assign(this.tables, snapshot)
  }
  transactionLevel(): number {
    return this.snapshots.length
  }

  async afterCommit(callback: () => unknown): Promise<void> {
    await callback()
  }
}

export class MemoryDatabase {
  readonly tables: Record<string, Row[]> = {}
  readonly connections = new Map<string, MemoryConnection>()
  disconnected = 0
  connection(name = 'default'): DatabaseConnection {
    let connection = this.connections.get(name)
    if (connection === undefined) {
      connection = new MemoryConnection(name, this.tables)
      this.connections.set(name, connection)
    }
    return connection as unknown as DatabaseConnection
  }
  table(table: string): QueryBuilder {
    return this.connection().table(table)
  }
  async disconnect(): Promise<void> {
    this.disconnected++
  }
  asManager(): DatabaseManager {
    return this as unknown as DatabaseManager
  }
}

/** Records call(command, parameters); `handlers` let a command act (e.g. create tables). */
export class RecordingConsoleKernel implements ConsoleKernel {
  async bootstrap(): Promise<void> {}
  readonly calls: Array<[string, Record<string, unknown>]> = []
  readonly handlers = new Map<string, () => number | void>()
  last = ''
  async handle(): Promise<number> { return 0 }
  async call(command: string, parameters: Record<string, unknown> = {}): Promise<number> {
    this.calls.push([command, parameters])
    const code = this.handlers.get(command)?.() ?? 0
    this.last = code === 0 ? '' : `${command} blew up\n`
    return code
  }
  output(): string { return this.last }
  all(): Record<string, Command> { return {} }
  register(): void {}
  command(): ClosureCommand { throw new Error('not used') }
}
