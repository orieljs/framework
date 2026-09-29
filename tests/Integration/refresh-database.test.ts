import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConfigRepository, DatabaseManager, type Application } from '@orieljs/framework/contracts'
import { RefreshDatabase, RefreshDatabaseState } from '@orieljs/framework/testing'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { IntegrationTest, MysqlIntegrationTest, PostgresIntegrationTest } from './support/IntegrationTest'

const fresh = () => void (RefreshDatabaseState.migrated = false)

/**
 * Two tests that together prove isolation: the first writes a post, the second finds none and no leaked transaction.
 * A transaction-backed refresh wraps each test in one transaction (level 1, like Laravel); the in-memory refresh
 * migrates a fresh database and has none (level 0).
 */
function isolation(t: IntegrationTest, level = 1): void {
  test('a post written in one test', async () => {
    await t.app.make(DatabaseManager).connection().table('posts').insert({ title: 'One', body: 'Text', user_id: (await t.user()).getKey() })
    await t.assertDatabaseCount('posts', 1)
  })

  test('is gone in the next, with only its own transaction open', async () => {
    await t.assertDatabaseCount('posts', 0)
    expect(t.app.make(DatabaseManager).connection().transactionLevel()).toBe(level)
  })
}

describe('SQLite :memory:, seeded', () => {
  beforeAll(fresh)
  const t = IntegrationTest.boot({ uses: [RefreshDatabase] })
  t.seed = true

  test('the seeded user exists and a post can be written', async () => {
    await t.assertDatabaseHas('users', { email: 'seeded@example.com' })
    await t.app.make(DatabaseManager).connection().table('posts').insert({ title: 'One', body: 'Text', user_id: 1 })
    await t.assertDatabaseCount('posts', 1)
  })

  test('the seeded user still exists, the post is gone, and no transaction is open (the in-memory refresh migrates afresh)', async () => {
    await t.assertDatabaseHas('users', { email: 'seeded@example.com' })
    await t.assertDatabaseCount('posts', 0)
    expect(t.app.make(DatabaseManager).connection().transactionLevel()).toBe(0)
  })
})

describe('SQLite file', () => {
  let dir: string
  beforeAll(() => {
    fresh()
    dir = mkdtempSync(join(tmpdir(), 'oriel-it-sqlite-'))
  })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  class FileSqliteTest extends IntegrationTest {
    protected override defineEnvironment(app: Application): Promise<void> {
      const config = app.make(ConfigRepository)
      const parent = super.defineEnvironment(app)
      return parent.then(() => config.set('database.connections.sqlite.database', join(dir, 'test.sqlite')))
    }
  }
  const t = FileSqliteTest.boot({ uses: [RefreshDatabase] })
  isolation(t)
})

describe.skipIf(!process.env.DB_PG_URL)('Postgres', () => {
  beforeAll(fresh)
  isolation(PostgresIntegrationTest.boot({ uses: [RefreshDatabase] }))
})

describe.skipIf(!process.env.DB_MYSQL_URL)('MySQL', () => {
  beforeAll(fresh)
  isolation(MysqlIntegrationTest.boot({ uses: [RefreshDatabase] }))
})
