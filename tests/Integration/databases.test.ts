import { DatabaseManager } from '@orieljs/framework/contracts'
import { beforeAll, describe, expect, test } from 'vitest'
import { DatabaseMigrations, RefreshDatabase, RefreshDatabaseState } from '@orieljs/framework/testing'
import { MysqlIntegrationTest, pgSchema, PostgresIntegrationTest } from './support/IntegrationTest'

describe.skipIf(!process.env.DB_PG_URL)('fixture on Postgres', () => {
  // The schema is migrated once per process; each database here needs its own.
  beforeAll(() => void (RefreshDatabaseState.migrated = false))
  const t = PostgresIntegrationTest.boot({ uses: [RefreshDatabase] })

  test('a user is stored in the fixture schema', async () => {
    const user = await t.user()
    await t.assertModelExists(user)
    const [row] = await t.app
      .make(DatabaseManager)
      .connection()
      .select<{ schema: string }>('select current_schema() as schema')
    expect(row?.schema).toBe(pgSchema())
  })
})

describe.skipIf(!process.env.DB_MYSQL_URL)('fixture on MySQL', () => {
  // The schema is migrated once per process; each database here needs its own.
  beforeAll(() => void (RefreshDatabaseState.migrated = false))
  const t = MysqlIntegrationTest.boot({ uses: [RefreshDatabase] })

  test('a user is stored in the fixture tables', async () => {
    const user = await t.user()
    await t.assertModelExists(user)
    await t.assertDatabaseCount('users', 1)
  })

  test('the previous test was rolled back', async () => {
    await t.assertDatabaseCount('users', 0)
  })
})

describe.skipIf(!process.env.DB_MYSQL_URL)('fixture on MySQL, seeded', () => {
  beforeAll(() => void (RefreshDatabaseState.migrated = false))
  const t = MysqlIntegrationTest.boot({ uses: [RefreshDatabase] })
  t.seed = true

  test('the refresh runs the seeder, like migrate:fresh --seed', async () => {
    await t.assertDatabaseHas('users', { email: 'seeded@example.com' })
  })
})

describe.skipIf(!process.env.DB_MYSQL_URL)('fixture on MySQL with a forbidden trait', () => {
  test('refuses DatabaseMigrations before touching the database', async () => {
    const t = new MysqlIntegrationTest()
    t.uses.push(DatabaseMigrations)
    await expect(t.setUp()).rejects.toThrow('cannot use DatabaseMigrations')
  })
})
