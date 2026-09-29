import type { DatabaseConnection, DatabaseManager, ModelInstance, QueryBuilder, Row } from '@orieljs/contracts'
import { assert, fail } from '../assert'

/** A table name, or a model (its table, and its connection when it has one). */
export type TableOrModel = string | ModelInstance

type SoftDeletable = ModelInstance & { getDeletedAtColumn?(): string; getConnectionName?(): string | undefined }

const SHOW = 3

function target(db: DatabaseManager, table: TableOrModel, connection?: string): { table: string; connection: DatabaseConnection } {
  if (typeof table === 'string') return { table, connection: db.connection(connection) }
  return { table: table.getTable(), connection: db.connection(connection ?? (table as SoftDeletable).getConnectionName?.()) }
}

/** where() per attribute; null matches IS NULL (Laravel's where($column, null)). */
function constrain(query: QueryBuilder, data: Row): QueryBuilder {
  for (const [column, value] of Object.entries(data)) {
    if (value === null) query.whereNull(column)
    else query.where(column, value)
  }
  return query
}

async function similar(connection: DatabaseConnection, table: string, data: Row): Promise<string> {
  const query = connection.table(table)
  const columns = Object.keys(data)
  if (columns.length > 0) query.select(...columns)
  const rows = (await query.limit(SHOW).get()).all()
  if (rows.length === 0) return 'The table is empty.'
  return `Found similar results: ${JSON.stringify(rows, null, 2)}`
}

export async function assertDatabaseHas(db: DatabaseManager, table: TableOrModel, data: Row, connection?: string): Promise<void> {
  const t = target(db, table, connection)
  if ((await constrain(t.connection.table(t.table), data).count()) > 0) return
  fail(`Failed asserting that a row in the table [${t.table}] matches the attributes ${JSON.stringify(data, null, 2)}.\n\n${await similar(t.connection, t.table, data)}`)
}

export async function assertDatabaseMissing(db: DatabaseManager, table: TableOrModel, data: Row, connection?: string): Promise<void> {
  const t = target(db, table, connection)
  const count = await constrain(t.connection.table(t.table), data).count()
  assert(count === 0, `Failed asserting that a row in the table [${t.table}] does not match the attributes ${JSON.stringify(data, null, 2)}.`)
}

export async function assertDatabaseCount(db: DatabaseManager, table: TableOrModel, expected: number, connection?: string): Promise<void> {
  const t = target(db, table, connection)
  const actual = await t.connection.table(t.table).count()
  assert(actual === expected, `Failed asserting that table [${t.table}] matches expected entries count of ${expected}. Entries found: ${actual}.`, { actual, expected })
}

function softDeleteTarget(db: DatabaseManager, table: TableOrModel, data: Row, connection: string | undefined, deletedAtColumn: string) {
  if (typeof table === 'string') return { ...target(db, table, connection), data, column: deletedAtColumn }
  const model = table as SoftDeletable
  return { ...target(db, model, connection), data: { [model.getKeyName()]: model.getKey() }, column: model.getDeletedAtColumn?.() ?? deletedAtColumn }
}

export async function assertSoftDeleted(db: DatabaseManager, table: TableOrModel, data: Row = {}, connection?: string, deletedAtColumn = 'deleted_at'): Promise<void> {
  const t = softDeleteTarget(db, table, data, connection, deletedAtColumn)
  const count = await constrain(t.connection.table(t.table), t.data).whereNotNull(t.column).count()
  assert(count > 0, `Failed asserting that any soft deleted row in the table [${t.table}] matches the attributes ${JSON.stringify(t.data, null, 2)}.`)
}

export async function assertNotSoftDeleted(db: DatabaseManager, table: TableOrModel, data: Row = {}, connection?: string, deletedAtColumn = 'deleted_at'): Promise<void> {
  const t = softDeleteTarget(db, table, data, connection, deletedAtColumn)
  const count = await constrain(t.connection.table(t.table), t.data).whereNull(t.column).count()
  assert(count > 0, `Failed asserting that any existing row in the table [${t.table}] matches the attributes ${JSON.stringify(t.data, null, 2)}.`)
}
