import type { SqliteDatabase, SqliteStatement } from 'kysely'
import { importOptional } from '@orieljs/support'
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

export const SQLITE_JOURNAL_MODES = ['delete', 'truncate', 'persist', 'memory', 'wal', 'off'] as const
export const SQLITE_SYNCHRONOUS = ['off', 'normal', 'full', 'extra'] as const
export type SqliteJournalMode = (typeof SQLITE_JOURNAL_MODES)[number]
export type SqliteSynchronous = (typeof SQLITE_SYNCHRONOUS)[number]

/**
 * SQLite's settings for a connection. Missing: a 5 s busy timeout, WAL, and synchronous NORMAL when the file is in WAL
 * mode afterwards (else SQLite's own FULL). `null`: no pragma, so SQLite's (and the driver's) own.
 */
export interface SqlitePragmas {
  /** Milliseconds to wait for a lock. */
  busyTimeout?: number | null
  journalMode?: SqliteJournalMode | null
  synchronous?: SqliteSynchronous | null
}

/** Runs one pragma; its rows when it returns any. */
function pragma(database: SqliteDatabase, sql: string): unknown[] {
  const statement = database.prepare(sql)
  if (statement.reader) return statement.all([])
  statement.run([])
  return []
}

function applyPragmas(database: SqliteDatabase, pragmas: SqlitePragmas): void {
  // The busy timeout first, so a second process waiting on the switch to WAL waits instead of failing.
  const busyTimeout = pragmas.busyTimeout === undefined ? 5000 : pragmas.busyTimeout
  if (busyTimeout !== null) pragma(database, `PRAGMA busy_timeout = ${busyTimeout}`)
  const value = (sql: string) => Object.values((pragma(database, sql)[0] ?? {}) as Record<string, unknown>)[0]
  // Some SQLite builds (bun:sqlite's) lower synchronous when WAL is asked for, even where the switch is refused (an
  // in-memory database, a read-only file): what it was before is put back unless the connection sets it.
  const synchronousBefore = pragmas.synchronous === undefined ? value('PRAGMA synchronous') : undefined
  const journalMode = pragmas.journalMode === undefined ? 'wal' : pragmas.journalMode
  if (journalMode !== null) {
    try {
      pragma(database, `PRAGMA journal_mode = ${journalMode.toUpperCase()}`)
    } catch {
      // A read-only file can't change its mode; it opens and reads in the mode it has.
    }
  }
  if (pragmas.synchronous === undefined) {
    if (value('PRAGMA journal_mode') === 'wal') pragma(database, 'PRAGMA synchronous = NORMAL')
    else if (value('PRAGMA synchronous') !== synchronousBefore) pragma(database, `PRAGMA synchronous = ${Number(synchronousBefore)}`)
  } else if (pragmas.synchronous !== null) {
    pragma(database, `PRAGMA synchronous = ${pragmas.synchronous.toUpperCase()}`)
  }
}

/**
 * Opens a SQLite database with bun:sqlite on Bun and better-sqlite3 on Node, with the same pragmas on both: by default
 * WAL, synchronous NORMAL and a 5 s busy timeout (`SqlitePragmas`).
 */
export async function openSqlite(filename: string, pragmas: SqlitePragmas = {}): Promise<SqliteDatabase> {
  let database: SqliteDatabase
  if (isBun()) {
    // A variable specifier keeps bundlers, Vite and the dependency checker from trying to resolve bun:sqlite on Node.
    const specifier = 'bun:sqlite'
    const { Database } = (await import(/* @vite-ignore */ specifier)) as { Database: new (filename: string) => BunDatabase }
    database = new BunSqliteDatabase(new Database(filename))
  } else {
    const { default: Database } = await importOptional('better-sqlite3', 'The sqlite connection', () => import('better-sqlite3'))
    database = new Database(filename)
  }
  try {
    applyPragmas(database, pragmas)
  } catch (error) {
    database.close()
    throw error
  }
  return database
}
