import { setTimeout as sleep } from 'node:timers/promises'
import {
  BunSqliteDatabase, Connection, createDialect, DatabaseConfigError, DatabaseError, formatDateTime, LogicError, parseDateTime, QueryError,
  type BunDatabase,
} from '@orieljs/database'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

let db: Connection

beforeEach(async () => {
  db = new Connection('sqlite', { driver: 'sqlite', database: ':memory:' })
  await db.statement('create table users (id integer primary key autoincrement, name varchar not null, active integer)')
})
afterEach(() => db.disconnect())

const names = async () => (await db.select<{ name: string }>('select name from users order by id')).map((row) => row.name)

describe('raw statements', () => {
  test('select, statement and affectingStatement bind ? placeholders', async () => {
    await db.statement('insert into users (name, active) values (?, ?)', ['Taylor', true])
    await db.statement('insert into users (name, active) values (?, ?)', ['Abigail', false])
    expect(await db.select('select name, active from users where active = ?', [true])).toEqual([{ name: 'Taylor', active: 1 }])
    expect(await db.affectingStatement('update users set active = ?', [1])).toBe(2)
  })

  test('a failing statement throws QueryError with the SQL and the connection name', async () => {
    const error = await db.select('select * from missing').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(QueryError)
    expect((error as QueryError).message).toMatch(/no such table: missing \(Connection: sqlite, SQL: select \* from missing\)/)
    // A server error: the exception handler reports it and hides the message outside debug.
    expect(error).toBeInstanceOf(DatabaseError)
    expect([(error as QueryError).kind, (error as QueryError).status]).toEqual(['Server', 500])
  })

  test('the number of bindings must match the placeholders', async () => {
    await expect(db.select('select ?', [])).rejects.toThrow('The query has 1 placeholders but 0 bindings were given')
    await expect(db.select('select ?', [])).rejects.toBeInstanceOf(LogicError)
  })

  test('the query log records statements while enabled', async () => {
    db.enableQueryLog()
    await db.select('select ? as one', [1])
    db.disableQueryLog()
    await db.select('select 2')
    expect(db.getQueryLog().map((q) => [q.query, q.bindings])).toEqual([['select ? as one', [1]]])
    db.flushQueryLog()
    expect(db.getQueryLog()).toEqual([])
  })
})

describe('bindings', () => {
  test('booleans become 1/0 except on pgsql, Dates become UTC Y-m-d H:i:s, objects become JSON', () => {
    const date = new Date(Date.UTC(2026, 0, 2, 3, 4, 5))
    expect(db.prepareValue(true)).toBe(1)
    expect(db.prepareValue(date)).toBe('2026-01-02 03:04:05')
    expect(db.prepareValue({ a: [1] })).toBe('{"a":[1]}')
    expect(db.prepareValue(undefined)).toBeNull()
    expect(new Connection('pg', { driver: 'pgsql' }).prepareValue(true)).toBe(true)
  })

  test('parseDateTime reads stored values as UTC', () => {
    expect(parseDateTime('2026-01-02 03:04:05').toISOString()).toBe('2026-01-02T03:04:05.000Z')
    expect(parseDateTime('2026-01-02').toISOString()).toBe('2026-01-02T00:00:00.000Z')
    expect(parseDateTime('2026-01-02 03:04:05+02').toISOString()).toBe('2026-01-02T01:04:05.000Z')
    expect(parseDateTime('2026-01-02T03:04:05.123Z').toISOString()).toBe('2026-01-02T03:04:05.123Z')
    expect(formatDateTime(parseDateTime('2026-01-02 03:04:05'))).toBe('2026-01-02 03:04:05')
    expect(() => parseDateTime('nope')).toThrow('Unable to parse [nope] as a date.')
  })
})

describe('transaction(fn)', () => {
  test('commits when the callback resolves and returns its value', async () => {
    const result = await db.transaction(async (connection) => {
      await connection.statement('insert into users (name) values (?)', ['Taylor'])
      expect(connection.transactionLevel()).toBe(1)
      return 'done'
    })
    expect(result).toBe('done')
    expect(await names()).toEqual(['Taylor'])
    expect(db.transactionLevel()).toBe(0)
  })

  test('rolls back and rethrows when the callback throws', async () => {
    await expect(
      db.transaction(async () => {
        await db.statement('insert into users (name) values (?)', ['Taylor'])
        throw new Error('boom')
      }),
    ).rejects.toThrow('boom')
    expect(await names()).toEqual([])
  })

  test('nested calls use savepoints: an inner failure only undoes the inner work', async () => {
    await db.transaction(async () => {
      await db.statement('insert into users (name) values (?)', ['outer'])
      await db
        .transaction(async () => {
          expect(db.transactionLevel()).toBe(2)
          await db.statement('insert into users (name) values (?)', ['inner'])
          throw new Error('inner failed')
        })
        .catch(() => undefined)
      expect(db.transactionLevel()).toBe(1)
    })
    expect(await names()).toEqual(['outer'])
  })

  test('only the calling async context joins the transaction', async () => {
    const inside = db
      .transaction(async () => {
        await db.statement('insert into users (name) values (?)', ['inside'])
        await sleep(20)
        throw new Error('rollback')
      })
      .catch(() => undefined)
    await sleep(5)
    // Not part of the transaction: on SQLite it waits for the connection, then commits on its own.
    const outside = db.statement('insert into users (name) values (?)', ['outside'])
    await Promise.all([inside, outside])
    expect(await names()).toEqual(['outside'])
  })
})

describe('beginTransaction() / commit() / rollBack()', () => {
  test('a pinned transaction captures every query until rollBack()', async () => {
    await db.beginTransaction()
    expect(db.transactionLevel()).toBe(1)
    await db.statement('insert into users (name) values (?)', ['Taylor'])
    await db.transaction(async () => {
      expect(db.transactionLevel()).toBe(2)
      await db.statement('insert into users (name) values (?)', ['nested'])
    })
    expect(await names()).toEqual(['Taylor', 'nested'])
    await db.rollBack()
    expect(db.transactionLevel()).toBe(0)
    expect(await names()).toEqual([])
  })

  test('nested begin uses a savepoint; commit keeps the work', async () => {
    await db.beginTransaction()
    await db.statement('insert into users (name) values (?)', ['a'])
    await db.beginTransaction()
    await db.statement('insert into users (name) values (?)', ['b'])
    await db.rollBack()
    await db.commit()
    expect(await names()).toEqual(['a'])
  })

  test('rollBack() with nothing open does nothing', async () => {
    await expect(db.rollBack()).resolves.toBeUndefined()
  })

  test('kysely() is the transaction while one is open', async () => {
    await db.beginTransaction()
    await db.kysely().insertInto('users').values({ name: 'via kysely' }).execute()
    await db.rollBack()
    expect(await names()).toEqual([])
  })
})

describe('dialects', () => {
  test('one Kysely dialect per driver', () => {
    // Tests can't import kysely directly (it's the Database package's dependency), so compare class names.
    expect(createDialect({ driver: 'sqlite', database: ':memory:' }).constructor.name).toBe('SqliteDialect')
    expect(createDialect({ driver: 'pgsql', url: 'postgres://localhost/x' }).constructor.name).toBe('PostgresDialect')
    expect(createDialect({ driver: 'mysql', url: 'mysql://localhost/x' }).constructor.name).toBe('MysqlDialect')
    expect(() => createDialect({ driver: 'oracle' } as never)).toThrow(DatabaseConfigError)
  })

  test('foreign keys are enforced on SQLite by default', async () => {
    expect(await db.select('PRAGMA foreign_keys')).toEqual([{ foreign_keys: 1 }])
  })

  test('BunSqliteDatabase adapts bun:sqlite statements to the better-sqlite3 shape', () => {
    const calls: unknown[][] = []
    const fake: BunDatabase = {
      close: () => calls.push(['close']),
      prepare: (sql) => ({
        columnNames: sql.startsWith('select') ? ['x'] : [],
        all: (...p) => (calls.push(['all', ...p]), [{ x: 1 }]),
        run: (...p) => (calls.push(['run', ...p]), { changes: 1, lastInsertRowid: 7 }),
        iterate: (...p) => (calls.push(['iterate', ...p]), [{ x: 1 }][Symbol.iterator]()),
      }),
    }
    const adapter = new BunSqliteDatabase(fake)
    const select = adapter.prepare('select ?')
    expect(select.reader).toBe(true)
    expect(select.all([5])).toEqual([{ x: 1 }])
    expect([...select.iterate([6])]).toEqual([{ x: 1 }])
    const insert = adapter.prepare('insert into t values (?)')
    expect(insert.reader).toBe(false)
    expect(insert.run([7])).toEqual({ changes: 1, lastInsertRowid: 7 })
    adapter.close()
    expect(calls).toEqual([['all', 5], ['iterate', 6], ['run', 7], ['close']])
  })
})
