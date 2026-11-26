import { AsyncLocalStorage } from 'node:async_hooks'
import type { DatabaseManager as DatabaseManagerContract, DriverName, Row } from '@orieljs/contracts'
import type { ConnectionConfig } from './Connectors/dialect'
import { Connection, type LoggedQuery } from './Connection'
import { DatabaseConfigError } from './errors'
import type { Builder } from './Query/Builder'
import { Expression } from './Query/Expression'
import { SchemaBuilder } from './Schema/Builder'

/** `config('database')`, in Laravel's config/database.php shape. */
export interface DatabaseConfig {
  default: string
  connections: Record<string, ConnectionConfig>
  /** Laravel 11: { table: 'migrations' }. A plain string (older Laravel) is accepted too. */
  migrations?: { table?: string } | string
}

/**
 * The DatabaseManager contract: named connections from config('database'), created on first use and cached.
 * Everything a connection does is also available here and runs on the default connection, as with Laravel's DB facade.
 * Named DatabaseManagerImpl so it never shadows the DatabaseManager token when both are re-exported.
 */
export class DatabaseManagerImpl implements DatabaseManagerContract {
  private readonly connections = new Map<string, Connection>()
  private defaultName: string | undefined
  /** usingConnection()'s name, for its own async context only: requests running beside it keep theirs. */
  private readonly using = new AsyncLocalStorage<string>()

  /** Pass the config, or a function that reads it (the provider reads config('database') lazily). */
  constructor(private readonly config: DatabaseConfig | (() => DatabaseConfig)) {}

  private settings(): DatabaseConfig {
    return typeof this.config === 'function' ? this.config() : this.config
  }

  /** A connection by name (default: config('database.default')). */
  connection(name?: string): Connection {
    const key = name ?? this.getDefaultConnection()
    let connection = this.connections.get(key)
    if (!connection) {
      const config = this.settings().connections[key]
      if (!config) throw new DatabaseConfigError(`Database connection [${key}] not configured.`)
      connection = new Connection(key, config)
      this.connections.set(key, connection)
    }
    return connection
  }

  getDefaultConnection(): string {
    return this.using.getStore() ?? this.defaultName ?? this.settings().default
  }

  /** Overrides config('database.default'); undefined clears the override. */
  setDefaultConnection(name: string | undefined): void {
    this.defaultName = name
  }

  /**
   * Runs `callback` with `name` as the default connection (Laravel's usingConnection()), for the callback's own async
   * context only: other requests running meanwhile keep their default. Without a name, just runs it.
   */
  async usingConnection<T>(name: string | undefined, callback: () => Promise<T>): Promise<T> {
    if (!name) return callback()
    return this.using.run(name, callback)
  }

  /** The connections opened so far. */
  getConnections(): Record<string, Connection> {
    return Object.fromEntries(this.connections)
  }

  /** The migrations table name (config('database.migrations.table'), default 'migrations'). */
  migrationsTable(): string {
    const migrations = this.settings().migrations
    return (typeof migrations === 'string' ? migrations : migrations?.table) ?? 'migrations'
  }

  /** Closes a connection's pool and forgets it; the next connection(name) opens a new one. */
  async disconnect(name?: string): Promise<void> {
    const key = name ?? this.getDefaultConnection()
    const connection = this.connections.get(key)
    this.connections.delete(key)
    await connection?.disconnect()
  }

  /** Laravel's purge(): the same as disconnect() here. */
  purge(name?: string): Promise<void> {
    return this.disconnect(name)
  }

  /** Closes every open connection (app shutdown, the end of a test). */
  async disconnectAll(): Promise<void> {
    const open = [...this.connections.values()]
    this.connections.clear()
    await Promise.all(open.map((connection) => connection.disconnect()))
  }

  /** The default connection's schema builder; Schema.connection(name) switches connections through this manager. */
  getSchemaBuilder(): SchemaBuilder {
    return new SchemaBuilder(this.connection(), (name) => this.connection(name))
  }

  /** A raw SQL fragment: DB.raw('count(*) as total'). */
  raw(value: string, bindings: readonly unknown[] = []): Expression {
    return new Expression(value, bindings)
  }

  // ---------------------------------------------------------------- the default connection

  getName(): string {
    return this.connection().getName()
  }

  getDriverName(): DriverName {
    return this.connection().getDriverName()
  }

  kysely(): ReturnType<Connection['kysely']> {
    return this.connection().kysely()
  }

  table<T = Row>(table: string | Expression): Builder<T> {
    return this.connection().table<T>(table)
  }

  query<T = Row>(): Builder<T> {
    return this.connection().query<T>()
  }

  select<T = Row>(query: string, bindings?: readonly unknown[]): Promise<T[]> {
    return this.connection().select<T>(query, bindings)
  }

  /** The first row of a raw select, or undefined. */
  async selectOne<T = Row>(query: string, bindings?: readonly unknown[]): Promise<T | undefined> {
    return (await this.connection().select<T>(query, bindings))[0]
  }

  /** Raw insert. Returns true, like Laravel's DB::insert(). */
  async insert(query: string, bindings?: readonly unknown[]): Promise<boolean> {
    await this.connection().statement(query, bindings)
    return true
  }

  /** Raw update; returns the number of affected rows. */
  update(query: string, bindings?: readonly unknown[]): Promise<number> {
    return this.connection().affectingStatement(query, bindings)
  }

  /** Raw delete; returns the number of affected rows. */
  delete(query: string, bindings?: readonly unknown[]): Promise<number> {
    return this.connection().affectingStatement(query, bindings)
  }

  statement(query: string, bindings?: readonly unknown[]): Promise<void> {
    return this.connection().statement(query, bindings)
  }

  affectingStatement(query: string, bindings?: readonly unknown[]): Promise<number> {
    return this.connection().affectingStatement(query, bindings)
  }

  transaction<R>(fn: (connection: Connection) => Promise<R>): Promise<R> {
    return this.connection().transaction(fn)
  }

  beginTransaction(): Promise<void> {
    return this.connection().beginTransaction()
  }

  /**
   * Laravel's DB::afterCommit(): waits for the transaction(fn) open in this async context, on the default connection
   * first, then on any other opened one; runs at once outside one. It opens no connection: one with a transaction is
   * open already.
   */
  async afterCommit(callback: () => unknown, onRollBack?: () => unknown): Promise<void> {
    const preferred = this.connections.get(this.getDefaultConnection())
    const opened = [...(preferred === undefined ? [] : [preferred]), ...this.connections.values()]
    const open = opened.find((connection) => connection.inTransactionContext())
    if (open === undefined) await callback()
    else await open.afterCommit(callback, onRollBack)
  }

  commit(): Promise<void> {
    return this.connection().commit()
  }

  rollBack(): Promise<void> {
    return this.connection().rollBack()
  }

  transactionLevel(): number {
    return this.connection().transactionLevel()
  }

  enableQueryLog(): void {
    this.connection().enableQueryLog()
  }

  disableQueryLog(): void {
    this.connection().disableQueryLog()
  }

  getQueryLog(): LoggedQuery[] {
    return this.connection().getQueryLog()
  }

  flushQueryLog(): void {
    this.connection().flushQueryLog()
  }
}
