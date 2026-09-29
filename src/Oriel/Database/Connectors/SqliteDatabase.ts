import type { SqliteDatabase, SqliteStatement } from 'kysely'
import { isBun } from '../runtime'

/** The part of bun:sqlite's Statement this adapter uses. */
export interface BunStatement {
  readonly columnNames: string[]
  all(...parameters: unknown[]): unknown[]
  run(...parameters: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint }
  iterate(...parameters: unknown[]): IterableIterator<unknown>
}

/** The part of bun:sqlite's Database this adapter uses. */
export interface BunDatabase {
  prepare(sql: string): BunStatement
  close(): void
}

/** Adapts bun:sqlite to the better-sqlite3 shape Kysely's SqliteDialect expects. */
export class BunSqliteDatabase implements SqliteDatabase {
  constructor(private readonly database: BunDatabase) {}

  close(): void {
    this.database.close()
  }

  prepare(sql: string): SqliteStatement {
    const statement = this.database.prepare(sql)
    return {
      // A statement that returns columns (SELECT, or anything with RETURNING) is a reader.
      reader: statement.columnNames.length > 0,
      all: (parameters) => statement.all(...parameters),
      run: (parameters) => statement.run(...parameters),
      iterate: (parameters) => statement.iterate(...parameters),
    }
  }
}

/** Opens a SQLite database with bun:sqlite on Bun and better-sqlite3 on Node. */
export async function openSqlite(filename: string): Promise<SqliteDatabase> {
  if (isBun()) {
    // A variable specifier keeps bundlers, Vite and the dependency checker from trying to resolve bun:sqlite on Node.
    const specifier = 'bun:sqlite'
    const { Database } = (await import(/* @vite-ignore */ specifier)) as { Database: new (filename: string) => BunDatabase }
    return new BunSqliteDatabase(new Database(filename))
  }
  const { default: Database } = await import('better-sqlite3')
  return new Database(filename)
}
