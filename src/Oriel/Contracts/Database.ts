import { token } from './Container'
import type { Enumerable } from './Support'

export type Operator = '=' | '!=' | '<>' | '<' | '<=' | '>' | '>=' | 'like' | 'not like' | 'ilike' | 'in' | 'not in'
export type Row = Record<string, unknown>

/** The minimal query surface other components rely on (Queue, Cache, Session, Validation, Notifications). */
export interface QueryBuilder<T = Row> {
  select(...columns: string[]): this
  where(column: string, value: unknown): this
  where(column: string, operator: Operator, value: unknown): this
  where(conditions: Row): this
  orWhere(column: string, value: unknown): this
  orWhere(column: string, operator: Operator, value: unknown): this
  whereIn(column: string, values: readonly unknown[]): this
  whereNotIn(column: string, values: readonly unknown[]): this
  whereNull(column: string): this
  whereNotNull(column: string): this
  orderBy(column: string, direction?: 'asc' | 'desc'): this
  limit(count: number): this
  offset(count: number): this
  lockForUpdate(): this
  get(): Promise<Enumerable<T>>
  first(): Promise<T | undefined>
  find(id: unknown): Promise<T | undefined>
  value<V = unknown>(column: string): Promise<V | undefined>
  pluck<V = unknown>(column: string): Promise<Enumerable<V>>
  count(): Promise<number>
  exists(): Promise<boolean>
  insert(values: Row | Row[]): Promise<void>
  insertGetId(values: Row, keyName?: string): Promise<number | string>
  update(values: Row): Promise<number>
  upsert(values: Row | Row[], uniqueBy: string[], update?: string[]): Promise<number>
  increment(column: string, amount?: number, extra?: Row): Promise<number>
  decrement(column: string, amount?: number, extra?: Row): Promise<number>
  delete(): Promise<number>
}

export type DriverName = 'pgsql' | 'mysql' | 'sqlite'

export interface DatabaseConnection {
  getName(): string
  getDriverName(): DriverName
  table<T = Row>(table: string): QueryBuilder<T>
  select<T = Row>(sql: string, bindings?: readonly unknown[]): Promise<T[]>
  statement(sql: string, bindings?: readonly unknown[]): Promise<void>
  /** Nested calls use savepoints. Rolls back if fn throws. */
  transaction<R>(fn: (connection: DatabaseConnection) => Promise<R>): Promise<R>
}

export interface DatabaseManager extends DatabaseConnection {
  connection(name?: string): DatabaseConnection
  disconnect(name?: string): Promise<void>
}
export const DatabaseManager = token<DatabaseManager>('Database.Manager')

/** What non-Database components may rely on from a model instance. */
export interface ModelInstance {
  exists: boolean
  getKey(): unknown
  getKeyName(): string
  getTable(): string
  getRouteKey(): unknown
  getRouteKeyName(): string
  getAttribute<T = unknown>(key: string): T
  setAttribute(key: string, value: unknown): this
  fill(attributes: Row): this
  save(): Promise<boolean>
  delete(): Promise<boolean>
  refresh(): Promise<this>
  toArray(): Row
  toJSON(): Row
}

export interface ModelStatic<M extends ModelInstance = ModelInstance> {
  new (): M
  query(): QueryBuilder<M>
  find(id: unknown): Promise<M | undefined>
  findOrFail(id: unknown): Promise<M>
}
