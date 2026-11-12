import { ConfigRepository, ConsoleKernel, DatabaseManager, type Application, type ModelInstance } from '@orieljs/contracts'
import { DatabaseMigrations, DatabaseTransactions, RefreshDatabase, RefreshDatabaseState, type TestTrait } from '@orieljs/testing'
import { Repository } from '@orieljs/config'
import { afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { usingInMemoryDatabase } from '../../src/Oriel/Testing/Database/traits'
import { KernelTest } from './support/app'
import { MemoryDatabase, type MemoryConnection, RecordingConsoleKernel } from './support/database'

interface Options {
  memory?: boolean
}

/** A real application with the in-memory database and a recording console kernel (fresh per test). */
class DatabaseTest extends KernelTest {
  dbOptions: Options = {}
  db = new MemoryDatabase()
  console = new RecordingConsoleKernel()

  protected override defineEnvironment(app: Application): void {
    super.defineEnvironment(app)
    this.db = new MemoryDatabase()
    this.console = new RecordingConsoleKernel()
    this.console.handlers.set('migrate:fresh', () => void (this.db.tables.users = []))
    this.console.handlers.set('migrate', () => void (this.db.tables.users = []))
    app.instance(DatabaseManager, this.db.asManager())
    app.instance(ConsoleKernel, this.console)
    app.make(ConfigRepository).set('database', {
      default: 'sqlite',
      connections: { sqlite: { driver: 'sqlite', database: this.dbOptions.memory === false ? '/tmp/app.sqlite' : ':memory:' } },
    })
  }

  connectionLog(): string[] {
    return (this.db.connections.get('default') as MemoryConnection).log
  }
}

function databaseTest(options: Options = {}, uses: TestTrait[] = []): DatabaseTest {
  const t = DatabaseTest.boot({ uses })
  t.dbOptions = options
  return t
}

const model = (attributes: Record<string, unknown>, table = 'users'): ModelInstance =>
  ({ exists: true, getKey: () => attributes.id, getKeyName: () => 'id', getTable: () => table, getDeletedAtColumn: () => 'deleted_at' }) as unknown as ModelInstance

describe('database assertions', () => {
  const t = databaseTest()

  beforeEach(async () => {
    await t.app.make(DatabaseManager).table('users').insert([
      { id: 1, email: 'ann@example.com', deleted_at: null },
      { id: 2, email: 'bo@example.com', deleted_at: '2026-01-01' },
    ])
  })

  test('assertDatabaseHas / Missing (null matches IS NULL), with similar rows in the failure', async () => {
    await t.assertDatabaseHas('users', { email: 'ann@example.com' })
    await t.assertDatabaseHas('users', { id: 1, deleted_at: null })
    await t.assertDatabaseMissing('users', { email: 'cy@example.com' })
    await expect(t.assertDatabaseHas('users', { email: 'cy@example.com' })).rejects.toThrow(
      /Failed asserting that a row in the table \[users\] matches the attributes \{\n  "email": "cy@example.com"\n\}\.\n\nFound similar results: \[/,
    )
    await expect(t.assertDatabaseHas('posts', { id: 1 })).rejects.toThrow('The table is empty.')
    await expect(t.assertDatabaseMissing('users', { id: 2 })).rejects.toThrow('does not match the attributes')
  })

  test('assertDatabaseCount / Empty', async () => {
    await t.assertDatabaseCount('users', 2)
    await t.assertDatabaseEmpty('posts')
    await expect(t.assertDatabaseCount('users', 5)).rejects.toThrow('Failed asserting that table [users] matches expected entries count of 5. Entries found: 2.')
  })

  test('model assertions use the model\'s table and key', async () => {
    await t.assertModelExists(model({ id: 1 }))
    await t.assertModelMissing(model({ id: 9 }))
    await t.assertSoftDeleted(model({ id: 2 }))
    await t.assertNotSoftDeleted(model({ id: 1 }))
    await t.assertSoftDeleted('users', { email: 'bo@example.com' })
    await expect(t.assertSoftDeleted(model({ id: 1 }))).rejects.toThrow('any soft deleted row in the table [users]')
    await expect(t.assertNotSoftDeleted('users', { id: 2 })).rejects.toThrow('any existing row in the table [users]')
  })

  test('the next test gets a new database', async () => {
    await t.assertDatabaseCount('users', 2) // only this test's beforeEach rows
  })
})

describe('RefreshDatabase', () => {
  describe('with in-memory SQLite', () => {
    const t = databaseTest({}, [RefreshDatabase])
    test('runs migrate for every new application, and no transaction', () => {
      expect(t.console.calls).toEqual([['migrate', {}]])
    })
  })

  describe('with a file or server database', () => {
    RefreshDatabaseState.migrated = false
    const t = databaseTest({ memory: false }, [RefreshDatabase])

    test('migrates fresh once, then wraps the test in a transaction that is rolled back', async () => {
      expect(t.console.calls).toEqual([['migrate:fresh', {}]])
      expect(t.connectionLog()).toEqual(['begin'])
      await t.app.make(DatabaseManager).table('users').insert({ id: 1 })
      await t.assertDatabaseCount('users', 1)
    })

    test('the next test does not migrate again, and starts clean', async () => {
      expect(t.console.calls).toEqual([])
      expect(t.connectionLog()).toEqual(['begin'])
    })
  })

  describe('seeding a file or server database with $seeder', () => {
    beforeAll(() => void (RefreshDatabaseState.migrated = false)) // the describe above already migrated this process
    const t = databaseTest({ memory: false }, [RefreshDatabase])
    t.seeder = 'UserSeeder'
    test('migrate:fresh gets --seeder alone (Database seeds without --seed)', () => {
      expect(t.console.calls).toEqual([['migrate:fresh', { '--seeder': 'UserSeeder' }]])
    })
  })

  describe('a test case with its own migrateFreshUsing()', () => {
    beforeAll(() => void (RefreshDatabaseState.migrated = false))
    class OwnRefresh extends DatabaseTest {
      refreshed = 0
      migrateFreshUsing(): void {
        this.refreshed += 1
      }
    }
    const t = OwnRefresh.boot({ uses: [RefreshDatabase] })
    t.dbOptions = { memory: false }

    test('runs instead of migrate:fresh, once per process, and the test is still wrapped in a transaction', () => {
      expect(t.console.calls).toEqual([])
      expect(t.refreshed).toBe(1)
      expect(t.connectionLog()).toEqual(['begin'])
    })

    test('and is not called again', () => {
      expect(t.refreshed).toBe(1)
    })
  })

  describe('seeding with $seed', () => {
    const t = databaseTest({}, [RefreshDatabase])
    t.seed = true
    test('passes --seed', () => {
      expect(t.console.calls).toEqual([['migrate', { '--seed': true }]])
    })
  })

  describe('seeding with $seeder', () => {
    const t = databaseTest({}, [RefreshDatabase])
    t.seeder = 'UserSeeder'
    test('passes --seeder', async () => {
      expect(t.console.calls).toEqual([['migrate', { '--seeder': 'UserSeeder' }]])
      await t.runSeeder('PostSeeder')
      expect(t.console.calls.at(-1)).toEqual(['db:seed', { '--class': 'PostSeeder' }])
    })
  })
})

describe('DatabaseMigrations and DatabaseTransactions', () => {
  describe('DatabaseMigrations', () => {
    const t = databaseTest({}, [DatabaseMigrations])
    let calls: Array<[string, Record<string, unknown>]> = []
    afterEach(() => void (calls = t.console.calls))
    test('migrate:fresh before the test', () => {
      expect(t.console.calls).toEqual([['migrate:fresh', {}]])
    })
    test('migrate:rollback after the previous one', () => {
      expect(calls.map(([command]) => command)).toEqual(['migrate:fresh', 'migrate:rollback'])
    })
  })

  describe('DatabaseTransactions', () => {
    const t = databaseTest({}, [DatabaseTransactions])
    test('begins without migrating', () => {
      expect(t.connectionLog()).toEqual(['begin'])
      expect(t.console.calls).toEqual([])
    })
  })

  test('teardown rolls back to the level before the test, including transactions the test left open', async () => {
    const db = new MemoryDatabase()
    const connection = db.connection() as unknown as MemoryConnection
    await connection.beginTransaction() // a level that isn't the test's: it must survive teardown
    const destroying: Array<() => unknown> = []
    const test = { app: { make: () => db.asManager() }, beforeApplicationDestroyed: (callback: () => unknown) => void destroying.push(callback) }
    await DatabaseTransactions.setUp(test as never)
    await db.table('users').insert({ id: 1 })
    await connection.beginTransaction() // left open by the test body
    expect(connection.transactionLevel()).toBe(3)
    for (const callback of destroying) await callback()
    expect(connection.transactionLevel()).toBe(1)
    expect(connection.log).toEqual(['begin', 'begin', 'begin', 'rollBack', 'rollBack'])
    expect(db.tables.users ?? []).toEqual([])
  })

  test('connectionsToTransact opens a transaction on each named connection', async () => {
    const db = new MemoryDatabase()
    const destroying: Array<() => unknown> = []
    const test = { app: { make: () => db.asManager() }, connectionsToTransact: ['default', 'audit'], beforeApplicationDestroyed: (callback: () => unknown) => void destroying.push(callback) }
    await DatabaseTransactions.setUp(test as never)
    expect([...db.connections.keys()]).toEqual(['default', 'audit'])
    for (const callback of destroying) await callback()
    expect([...db.connections.values()].map((connection) => connection.log)).toEqual([['begin', 'rollBack'], ['begin', 'rollBack']])
  })

  test('a failing migration command fails the test with its output', async () => {
    const kernel = new RecordingConsoleKernel()
    kernel.handlers.set('migrate:fresh', () => 1)
    const test = { app: { bound: () => true, make: (token: unknown) => (token === ConsoleKernel ? kernel : { get: () => undefined }) }, beforeApplicationDestroyed() {} }
    await expect(DatabaseMigrations.setUp(test as never)).rejects.toThrow('[migrate:fresh] failed with exit code 1:\nmigrate:fresh blew up')
  })
})

describe('usingInMemoryDatabase()', () => {
  const appWith = (connection: Record<string, unknown>) =>
    ({ make: () => new Repository({ database: { default: 'main', connections: { main: connection } } }) }) as unknown as Application

  test('a pgsql connection whose database reads :memory: is not in memory', () => {
    expect(usingInMemoryDatabase(appWith({ driver: 'pgsql', database: ':memory:', url: 'postgres://h/app' }))).toBe(false)
  })

  test('a SQLite memory database is', () => {
    expect(usingInMemoryDatabase(appWith({ driver: 'sqlite', database: ':memory:' }))).toBe(true)
  })

  test('a SQLite file is not', () => {
    expect(usingInMemoryDatabase(appWith({ driver: 'sqlite', database: '/tmp/app.sqlite' }))).toBe(false)
  })
})
