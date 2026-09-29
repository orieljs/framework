import { Connection } from '@orieljs/framework'
import { RefreshDatabase, RefreshDatabaseState } from '@orieljs/framework/testing'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { MYSQL_LOCK, MysqlIntegrationTest } from './support/IntegrationTest'

// The holder keeps the lock for longer than vitest's default hook timeout (10s); the waiter below must outlast it.
const HOLD_MS = 11_000

describe.skipIf(!process.env.DB_MYSQL_URL)('a file waiting for the MySQL lock', () => {
  let holder: Connection | undefined
  let heldAt = 0
  beforeAll(async () => {
    holder = new Connection('holder', { driver: 'mysql', url: process.env.DB_MYSQL_URL })
    await holder.beginTransaction()
    await holder.select('select get_lock(?, 60) as got', [MYSQL_LOCK])
    heldAt = Date.now()
    setTimeout(() => void holder?.select('select release_lock(?)', [MYSQL_LOCK]), HOLD_MS)
  })
  afterAll(async () => {
    await holder?.disconnect()
  })

  test('the holder has the lock', () => {
    expect(heldAt).toBeGreaterThan(0)
  })

  describe('the waiter', () => {
    beforeAll(() => void (RefreshDatabaseState.migrated = false))
    const t = MysqlIntegrationTest.boot({ uses: [RefreshDatabase] })

    test('gets the lock after the holder lets go, well past the default hook timeout', async () => {
      expect(Date.now() - heldAt).toBeGreaterThanOrEqual(HOLD_MS - 1000)
      await t.assertDatabaseCount('users', 0)
    })
  })
})
