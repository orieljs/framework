import { chmodSync, existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Connection, DatabaseConfigError } from '@orieljs/database'
import { afterEach, expect, test } from 'vitest'
import { openSqlite } from '../../src/Oriel/Database/Connectors/SqliteDatabase'

// SQLite's own settings on a connection: WAL, synchronous NORMAL and a 5 s busy timeout unless the connection says
// otherwise, on better-sqlite3 (Node) and bun:sqlite (Bun) alike.

const isBun = (process.versions as { bun?: string }).bun !== undefined
const dirs: string[] = []
const connections: Connection[] = []

afterEach(async () => {
  await Promise.all(connections.splice(0).map((connection) => connection.disconnect()))
  for (const dir of dirs.splice(0)) {
    chmodSync(dir, 0o755)
    rmSync(dir, { recursive: true, force: true })
  }
})

function tempFile(): string {
  const dir = mkdtempSync(join(tmpdir(), 'oriel-sqlite-'))
  dirs.push(dir)
  return join(dir, 'database.sqlite')
}

function open(config: Record<string, unknown>): Connection {
  const connection = new Connection('sqlite', { driver: 'sqlite', ...config } as never)
  connections.push(connection)
  return connection
}

const pragma = async (connection: Connection, name: string) => Object.values((await connection.select<Record<string, unknown>>(`PRAGMA ${name}`))[0]!)[0]

/** A file written the way an older app wrote it: rollback journal, one row. */
async function oldFile(): Promise<string> {
  const file = tempFile()
  const database = await openSqlite(file)
  database.prepare('PRAGMA journal_mode = DELETE').all([])
  database.prepare('CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT)').run([])
  database.prepare("INSERT INTO items (name) VALUES ('kept')").run([])
  database.close()
  return file
}

test('a file database opened through its connection runs in WAL mode with synchronous NORMAL and a 5 s busy timeout, and a write leaves database.sqlite-wal beside it', async () => {
  const file = tempFile()
  const db = open({ database: file })
  expect([await pragma(db, 'journal_mode'), await pragma(db, 'synchronous'), await pragma(db, 'busy_timeout')]).toEqual(['wal', 1, 5000])
  await db.statement('CREATE TABLE items (id INTEGER PRIMARY KEY)')
  await db.statement('INSERT INTO items (id) VALUES (1)')
  expect(existsSync(`${file}-wal`)).toBe(true)
})

test('an existing rollback-journal file keeps its rows and turns WAL', async () => {
  const db = open({ database: await oldFile() })
  expect(await pragma(db, 'journal_mode')).toBe('wal')
  expect(await db.select('SELECT name FROM items')).toEqual([{ name: 'kept' }])
})

test("journal_mode, synchronous and busy_timeout from the connection apply, null leaves SQLite's own, and a bad value fails naming the allowed ones", async () => {
  const set = open({ database: tempFile(), journal_mode: 'truncate', synchronous: 'full', busy_timeout: 1234 })
  expect([await pragma(set, 'journal_mode'), await pragma(set, 'synchronous'), await pragma(set, 'busy_timeout')]).toEqual(['truncate', 2, 1234])

  // null: no pragma, so SQLite's (and the driver's) own: rollback journal, FULL, and better-sqlite3's 5 s or bun:sqlite's 0.
  const own = open({ database: tempFile(), journal_mode: null, synchronous: null, busy_timeout: null })
  expect([await pragma(own, 'journal_mode'), await pragma(own, 'synchronous'), await pragma(own, 'busy_timeout')]).toEqual(['delete', 2, isBun ? 0 : 5000])

  const refused = async (config: Record<string, unknown>) => {
    const error = await (async () => {
      await open({ database: tempFile(), ...config }).select('SELECT 1')
    })().catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(DatabaseConfigError)
    return (error as Error).message
  }
  expect(await refused({ journal_mode: 'fast' })).toContain("'delete', 'truncate', 'persist', 'memory', 'wal' or 'off'")
  expect(await refused({ synchronous: 'sometimes' })).toContain("'off', 'normal', 'full' or 'extra'")
  expect(await refused({ busy_timeout: -1 })).toContain('busy_timeout')
})

test(':memory: still works, in memory mode, synchronous untouched', async () => {
  // Untouched: the driver's own, read from a connection that sets nothing (FULL on better-sqlite3, NORMAL on bun:sqlite).
  const own = await pragma(open({ database: ':memory:', journal_mode: null, synchronous: null, busy_timeout: null }), 'synchronous')
  const db = open({ database: ':memory:' })
  expect([await pragma(db, 'journal_mode'), await pragma(db, 'synchronous')]).toEqual(['memory', own])
  await db.statement('CREATE TABLE items (id INTEGER PRIMARY KEY)')
  await db.statement('INSERT INTO items (id) VALUES (1)')
  expect(await db.select('SELECT id FROM items')).toEqual([{ id: 1 }])
})

test.skipIf(process.getuid?.() === 0)('a read-only file still opens and reads', async () => {
  const file = await oldFile()
  chmodSync(file, 0o444)
  const db = open({ database: file })
  expect(await db.select('SELECT name FROM items')).toEqual([{ name: 'kept' }])
  expect(await pragma(db, 'journal_mode')).toBe('delete')
  expect(await pragma(db, 'synchronous')).toBe(2)
})
