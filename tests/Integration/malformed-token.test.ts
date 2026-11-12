import { RefreshDatabase, RefreshDatabaseState } from '@orieljs/framework/testing'
import { beforeAll, describe, test } from 'vitest'
import { IntegrationTest, MysqlIntegrationTest, PostgresIntegrationTest } from './support/IntegrationTest'

/** A token whose id part isn't a number is nobody's token: 401, not a database error. */
function suite(t: IntegrationTest): void {
  test('a malformed token id answers 401', async () => {
    await t.user()
    ;(await t.withToken('abc|xyz').getJson('/api/user')).assertUnauthorized()
    ;(await t.withToken('1.5|xyz').getJson('/api/user')).assertUnauthorized()
    ;(await t.withToken('99999999999999999999|xyz').getJson('/api/user')).assertUnauthorized()
  })
}

/** Each database migrates its own tables: RefreshDatabase remembers one migration for the whole file otherwise. */
const fresh = () => void (RefreshDatabaseState.migrated = false)

describe('SQLite', () => {
  beforeAll(fresh)
  suite(IntegrationTest.boot({ uses: [RefreshDatabase] }))
})
describe.skipIf(!process.env.DB_PG_URL)('Postgres', () => {
  beforeAll(fresh)
  suite(PostgresIntegrationTest.boot({ uses: [RefreshDatabase] }))
})
describe.skipIf(!process.env.DB_MYSQL_URL)('MySQL', () => {
  beforeAll(fresh)
  suite(MysqlIntegrationTest.boot({ uses: [RefreshDatabase] }))
})
