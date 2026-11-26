import { AsyncLocalStorage } from 'node:async_hooks'
import { Kysely, sql, type CompiledQuery, type ControlledTransaction, type QueryResult, type RawBuilder } from 'kysely'
import type { DatabaseConnection, DriverName, Row } from '@orieljs/contracts'
import { createDialect, type ConnectionConfig } from './Connectors/dialect'
import { QueryError } from './errors'
import { Builder } from './Query/Builder'
import { Expression, rawWithBindings } from './Query/Expression'
import { prepareValue } from './Query/values'
import { SchemaBuilder } from './Schema/Builder'

/** One open transaction level. Level 1 is the real transaction; deeper levels are savepoints named trans<level>. */
interface TransactionFrame {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly trx: ControlledTransaction<any>
  readonly level: number
  /** An inner level's savepoint, named per frame. */
  readonly savepoint?: string
  /**
   * Inner transactions under one level take turns. Savepoints are a stack on one connection: rolling one back undoes
   * everything after it, a sibling's committed work included, so a sibling waits for the one before it to end.
   */
  turn: Promise<void>
  /** Hands the parent's turn to the next sibling, once this inner level has ended. */
  readonly endTurn?: () => void
  /** The level this one is nested in. */
  readonly parent?: TransactionFrame
  /** Opened by beginTransaction(): open for every async context until commit() or rollBack(). */
  pinned?: boolean
  /** The testing traits' transaction (Laravel's callbacksShouldIgnore()): it holds no afterCommit() callbacks. */
  ignoresCallbacks?: boolean
  /** afterCommit() callbacks, run once the outermost transaction(fn) commits; dropped on rollback. */
  readonly callbacks: Array<() => unknown>
  /** afterCommit()'s onRollBack callbacks, run if this level (or, once it commits, the one it's nested in) rolls back. */
  readonly rollbacks: Array<() => unknown>
  /** How the level ended, once it has: a callback added later still follows it. */
  ended?: 'commit' | 'rollback'
}

/** Whether afterCommit() callbacks wait in this level: any but the testing traits' transaction. */
function holdsCallbacks(frame: TransactionFrame | undefined): frame is TransactionFrame {
  return frame !== undefined && frame.ignoresCallbacks !== true
}

export interface LoggedQuery {
  query: string
  bindings: readonly unknown[]
  time: number
}

/**
 * A named database connection on Kysely.
 *
 * Transactions: `transaction(fn)` is bound to the async context that called it (AsyncLocalStorage), so a
 * transaction in one request never captures another request's queries. `beginTransaction()` instead pins the
 * transaction to the whole connection until `commit()`/`rollBack()`; that is what RefreshDatabase needs.
 * Nested levels use savepoints (trans2, trans3, …) either way.
 */
export class Connection implements DatabaseConnection {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  protected readonly db: Kysely<any>
  private readonly context = new AsyncLocalStorage<TransactionFrame>()
  private readonly pinned: TransactionFrame[] = []
  private savepoints = 0
  private loggingQueries = false
  private queryLog: LoggedQuery[] = []

  constructor(
    protected readonly name: string,
    protected readonly config: ConnectionConfig,
  ) {
    this.db = new Kysely({ dialect: createDialect(config) })
  }

  getName(): string {
    return this.name
  }

  getDriverName(): DriverName {
    return this.config.driver
  }

  getConfig(): ConnectionConfig {
    return this.config
  }

  /** A query builder for a table: connection.table('users').where('votes', '>', 100).get(). */
  table<T = Row>(table: string | Expression): Builder<T> {
    return new Builder<T>(this, table)
  }

  /** A query builder with no table yet (use from()). */
  query<T = Row>(): Builder<T> {
    return new Builder<T>(this)
  }

  /** Schema operations on this connection (Laravel's getSchemaBuilder()). */
  getSchemaBuilder(): SchemaBuilder {
    return new SchemaBuilder(this)
  }

  /** Raw Kysely access. Inside a transaction this is the transaction, so queries join it. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  kysely(): Kysely<any> {
    return this.current()?.trx ?? this.db
  }

  /** Normalizes a value for this driver (booleans, Dates, JSON). */
  prepareValue(value: unknown): unknown {
    return prepareValue(value, this.config.driver)
  }

  /** Compiles a Kysely raw builder against this connection's dialect. */
  compile(query: RawBuilder<unknown>): CompiledQuery {
    return query.compile(this.db)
  }

  /** Runs a compiled statement on the current executor (the transaction, when one is open). */
  async execute<T = Row>(query: RawBuilder<unknown> | CompiledQuery): Promise<QueryResult<T>> {
    const compiled = 'compile' in query ? this.compile(query) : query
    const started = performance.now()
    try {
      return await this.kysely().executeQuery<T>(compiled)
    } catch (error) {
      throw new QueryError(this.name, compiled.sql, compiled.parameters, error)
    } finally {
      if (this.loggingQueries) {
        this.queryLog.push({ query: compiled.sql, bindings: compiled.parameters, time: performance.now() - started })
      }
    }
  }

  /** Raw select with `?` placeholders. */
  async select<T = Row>(query: string, bindings: readonly unknown[] = []): Promise<T[]> {
    return (await this.execute<T>(this.raw(query, bindings))).rows
  }

  /** Raw statement with `?` placeholders. */
  async statement(query: string, bindings: readonly unknown[] = []): Promise<void> {
    await this.execute(this.raw(query, bindings))
  }

  /** Raw statement; returns the number of affected rows. */
  async affectingStatement(query: string, bindings: readonly unknown[] = []): Promise<number> {
    return Number((await this.execute(this.raw(query, bindings))).numAffectedRows ?? 0)
  }

  private raw(query: string, bindings: readonly unknown[]): RawBuilder<unknown> {
    return rawWithBindings(query, bindings.map((value) => this.prepareValue(value)))
  }

  /** Runs fn in a transaction (a savepoint when nested). Commits when fn resolves, rolls back and rethrows when it throws. */
  async transaction<R>(fn: (connection: this) => Promise<R>): Promise<R> {
    const frame = await this.open()
    let result: R
    try {
      result = await this.context.run(frame, () => fn(this))
    } catch (error) {
      try {
        await this.close(frame, 'rollback')
      } finally {
        await this.rolledBack(frame)
      }
      throw error
    }
    try {
      await this.close(frame, 'commit')
    } catch (error) {
      await this.rolledBack(frame)
      throw error
    }
    await this.committed(frame)
    return result
  }

  /** A committed level hands its callbacks to the transaction(fn) it's nested in, or runs them, outside its context. */
  private async committed(frame: TransactionFrame): Promise<void> {
    frame.ended = 'commit'
    if (holdsCallbacks(frame.parent)) {
      frame.parent.callbacks.push(...frame.callbacks.splice(0))
      frame.parent.rollbacks.push(...frame.rollbacks.splice(0))
      return
    }
    frame.rollbacks.length = 0
    for (const callback of frame.callbacks.splice(0)) await this.context.exit(() => callback())
  }

  /** A level that rolled back drops its callbacks and runs its onRollBack ones, outside its context. */
  private async rolledBack(frame: TransactionFrame): Promise<void> {
    frame.ended = 'rollback'
    frame.callbacks.length = 0
    for (const callback of frame.rollbacks.splice(0)) await this.runQuietly(callback)
  }

  /** An onRollBack callback's failure must not hide the error that rolled the transaction back. */
  private async runQuietly(callback: () => unknown): Promise<void> {
    try {
      await this.context.exit(() => callback())
    } catch {
      // The transaction's own error is the one its caller gets.
    }
  }

  /** Starts a transaction that stays open, for every async context, until commit()/rollBack(). */
  async beginTransaction(): Promise<void> {
    const frame = await this.open()
    frame.pinned = true
    this.pinned.push(frame)
  }

  /**
   * @internal RefreshDatabase's and DatabaseTransactions': the level beginTransaction() just opened holds no
   * afterCommit() callbacks, so they run as they would without the test's transaction (Laravel's
   * callbacksShouldIgnore()), and a test's own transaction(fn) or beginTransaction() runs them at its commit.
   */
  ignoreAfterCommitAtCurrentLevel(): void {
    const frame = this.pinned.at(-1)
    if (frame) frame.ignoresCallbacks = true
  }

  /**
   * Laravel's DB::afterCommit(): runs the callback once the transaction open here commits, the outermost one when
   * they're nested, and drops it if that level rolls back: a transaction(fn) open in this async context, or a level
   * beginTransaction() opened. Outside one, or in only the testing traits' transaction, it runs at once.
   * `onRollBack` runs instead when the level that holds the callback rolls back. A callback added once its level has
   * ended (by work nobody awaited) follows it: held by the level it was committed into, run if the commit is done,
   * dropped if it rolled back.
   */
  async afterCommit(callback: () => unknown, onRollBack?: () => unknown): Promise<void> {
    let frame = this.context.getStore() ?? this.pinned.at(-1)
    while (frame?.ended === 'commit') frame = holdsCallbacks(frame.parent) ? frame.parent : undefined
    if (!holdsCallbacks(frame)) {
      await callback()
      return
    }
    if (frame.ended === 'rollback') {
      if (onRollBack !== undefined) await this.runQuietly(onRollBack)
      return
    }
    frame.callbacks.push(callback)
    if (onRollBack !== undefined) frame.rollbacks.push(onRollBack)
  }

  /** @internal Whether a transaction is open here that afterCommit() would wait for. */
  inTransactionContext(): boolean {
    return holdsCallbacks(this.context.getStore() ?? this.pinned.at(-1))
  }

  /** Commits the innermost level opened by beginTransaction(), then runs (or hands up) its afterCommit() callbacks. */
  async commit(): Promise<void> {
    const frame = this.pinned.pop()
    if (!frame) return
    try {
      await this.close(frame, 'commit')
    } catch (error) {
      await this.rolledBack(frame)
      throw error
    }
    await this.committed(frame)
  }

  /** Rolls back the innermost level opened by beginTransaction(), dropping its afterCommit() callbacks. */
  async rollBack(): Promise<void> {
    const frame = this.pinned.pop()
    if (!frame) return
    try {
      await this.close(frame, 'rollback')
    } finally {
      await this.rolledBack(frame)
    }
  }

  transactionLevel(): number {
    return this.current()?.level ?? 0
  }

  enableQueryLog(): void {
    this.loggingQueries = true
  }

  disableQueryLog(): void {
    this.loggingQueries = false
  }

  getQueryLog(): LoggedQuery[] {
    return [...this.queryLog]
  }

  flushQueryLog(): void {
    this.queryLog = []
  }

  async disconnect(): Promise<void> {
    await this.db.destroy()
  }

  /** The innermost open level: the context's own transaction or a pinned one, whichever is deeper. */
  private current(): TransactionFrame | undefined {
    const own = this.context.getStore()
    const pinned = this.pinned.at(-1)
    if (!own) return pinned
    if (!pinned) return own
    return pinned.level > own.level ? pinned : own
  }

  private async open(): Promise<TransactionFrame> {
    const parent = this.current()
    if (!parent) return { trx: await this.db.startTransaction().execute(), level: 1, turn: Promise.resolve(), callbacks: [], rollbacks: [] }
    const previous = parent.turn
    let endTurn!: () => void
    parent.turn = new Promise<void>((resolve) => (endTurn = resolve))
    await previous
    const level = parent.level + 1
    const savepoint = `trans${level}_${++this.savepoints}`
    try {
      await sql.raw(`SAVEPOINT ${savepoint}`).execute(parent.trx)
    } catch (error) {
      endTurn()
      throw error
    }
    return { trx: parent.trx, level, savepoint, turn: Promise.resolve(), endTurn, parent, callbacks: [], rollbacks: [] }
  }

  private async close(frame: TransactionFrame, action: 'commit' | 'rollback'): Promise<void> {
    try {
      if (frame.level === 1) {
        await (action === 'commit' ? frame.trx.commit() : frame.trx.rollback()).execute()
      } else if (action === 'commit') {
        await sql.raw(`RELEASE SAVEPOINT ${frame.savepoint}`).execute(frame.trx)
      } else {
        await sql.raw(`ROLLBACK TO SAVEPOINT ${frame.savepoint}`).execute(frame.trx)
      }
    } finally {
      frame.endTurn?.()
    }
  }
}
