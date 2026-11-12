import { DatabaseManager } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Connection, DatabaseConfigError, DatabaseManagerImpl, DB, Expression, type DatabaseConfig } from '@orieljs/database'
import { afterEach, describe, expect, test } from 'vitest'

const config = (): DatabaseConfig => ({
  default: 'main',
  connections: {
    main: { driver: 'sqlite', database: ':memory:' },
    other: { driver: 'sqlite', database: ':memory:' },
  },
})

let manager: DatabaseManagerImpl
afterEach(() => manager?.disconnectAll())

describe('connections', () => {
  test('connection() opens the default or a named connection once and caches it', () => {
    manager = new DatabaseManagerImpl(config())
    const main = manager.connection()
    expect(main).toBeInstanceOf(Connection)
    expect(main.getName()).toBe('main')
    expect(manager.connection('main')).toBe(main)
    expect(manager.connection('other')).not.toBe(main)
    expect(Object.keys(manager.getConnections())).toEqual(['main', 'other'])
  })

  test("usingConnection doesn't change the default for other async contexts", async () => {
    manager = new DatabaseManagerImpl(config())
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    const seen: string[] = []
    const using = manager.usingConnection('other', async () => {
      seen.push(`inside ${manager.getDefaultConnection()}`)
      await manager.usingConnection('main', async () => void seen.push(`nested ${manager.getDefaultConnection()}`))
      seen.push(`after nested ${manager.getDefaultConnection()}`)
      await held
      seen.push(`still ${manager.getDefaultConnection()}`)
    })
    const elsewhere = (async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      seen.push(`elsewhere ${manager.getDefaultConnection()} ${manager.connection().getName()}`)
      release()
    })()
    await Promise.all([using, elsewhere])
    expect(seen).toEqual(['inside other', 'nested main', 'after nested other', 'elsewhere main main', 'still other'])
    expect(manager.getDefaultConnection()).toBe('main')
  })

  test('an unknown connection is a configuration error', () => {
    manager = new DatabaseManagerImpl(config())
    expect(() => manager.connection('nope')).toThrow(DatabaseConfigError)
    expect(() => manager.connection('nope')).toThrow('Database connection [nope] not configured.')
  })

  test('the config is read lazily, when a connection is first opened', () => {
    const settings = config()
    manager = new DatabaseManagerImpl(() => settings)
    settings.default = 'other'
    expect(manager.connection().getName()).toBe('other')
    manager.setDefaultConnection('main')
    expect(manager.getDefaultConnection()).toBe('main')
    expect(manager.getName()).toBe('main')
  })

  test('disconnect() closes and forgets a connection; the next call opens a fresh one', async () => {
    manager = new DatabaseManagerImpl(config())
    await manager.statement('create table t (id integer)')
    const before = manager.connection()
    await manager.disconnect()
    expect(manager.connection()).not.toBe(before)
    // A new in-memory database: the table is gone.
    await expect(manager.select('select * from t')).rejects.toThrow(/no such table: t/)
  })

  test('disconnectAll() on the contract closes every open connection (the application shutdown calls it)', async () => {
    manager = new DatabaseManagerImpl(config())
    await manager.connection('main').statement('create table t (id integer)')
    await manager.connection('other').statement('create table t (id integer)')
    const contract: DatabaseManager = manager
    await contract.disconnectAll()
    expect(manager.getConnections()).toEqual({})
    await expect(manager.connection('other').select('select * from t')).rejects.toThrow(/no such table: t/)
  })

  test('the migrations table name follows config (Laravel 11 array or older string form)', () => {
    expect(new DatabaseManagerImpl(config()).migrationsTable()).toBe('migrations')
    expect(new DatabaseManagerImpl({ ...config(), migrations: { table: 'schema_log' } }).migrationsTable()).toBe('schema_log')
    expect(new DatabaseManagerImpl({ ...config(), migrations: 'old_style' }).migrationsTable()).toBe('old_style')
  })
})

describe('the default connection, through the manager', () => {
  test('raw statements, the query builder and transactions', async () => {
    manager = new DatabaseManagerImpl(config())
    expect(manager.getDriverName()).toBe('sqlite')
    await manager.statement('create table users (id integer primary key autoincrement, name varchar)')
    expect(await manager.insert('insert into users (name) values (?)', ['Taylor'])).toBe(true)
    expect(await manager.update('update users set name = ? where name = ?', ['Otwell', 'Taylor'])).toBe(1)
    expect(await manager.selectOne('select name from users')).toEqual({ name: 'Otwell' })
    await manager.table('users').insert({ name: 'Abigail' })
    expect(await manager.table('users').count()).toBe(2)
    await manager
      .transaction(async (connection) => {
        await connection.table('users').delete()
        throw new Error('undo')
      })
      .catch(() => undefined)
    expect(await manager.table('users').count()).toBe(2)
    expect(await manager.delete('delete from users where name = ?', ['Abigail'])).toBe(1)
  })

  test('beginTransaction()/rollBack() wrap everything in between (RefreshDatabase)', async () => {
    manager = new DatabaseManagerImpl(config())
    await manager.statement('create table items (id integer)')
    await manager.beginTransaction()
    expect(manager.transactionLevel()).toBe(1)
    await manager.table('items').insert({ id: 1 })
    await manager.rollBack()
    expect(manager.transactionLevel()).toBe(0)
    expect(await manager.table('items').count()).toBe(0)
  })

  test('the query log is the default connection\'s', async () => {
    manager = new DatabaseManagerImpl(config())
    manager.enableQueryLog()
    await manager.select('select 1')
    expect(manager.getQueryLog().map((entry) => entry.query)).toEqual(['select 1'])
    manager.flushQueryLog()
    manager.disableQueryLog()
    expect(manager.getQueryLog()).toEqual([])
  })
})

describe('the DB facade', () => {
  test('resolves the DatabaseManager binding from the current container', async () => {
    manager = new DatabaseManagerImpl(config())
    const app = new Container()
    app.instance(DatabaseManager, manager)
    await app.run(async () => {
      await DB.statement('create table posts (id integer primary key, title varchar)')
      await DB.table('posts').insert({ id: 1, title: 'Hello' })
      expect(await DB.table('posts').value('title')).toBe('Hello')
      expect(DB.connection('other').getName()).toBe('other')
      expect(await DB.transaction(async () => DB.transactionLevel())).toBe(1)
      expect(DB.getFacadeRoot()).toBe(manager)
    })
  })

  test('DB.raw() builds an Expression without an application', () => {
    const expression = DB.raw('count(*) as total')
    expect(expression).toBeInstanceOf(Expression)
    expect(expression.value).toBe('count(*) as total')
  })
})
