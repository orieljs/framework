import { describe, expect, test } from 'vitest'
import { openSqlite } from '../../src/Oriel/Database/Connectors/SqliteDatabase'

describe('SQLite', () => {
  test('a SQLite connection waits 5 seconds for a lock', async () => {
    const database = await openSqlite(':memory:')

    const rows = database.prepare('PRAGMA busy_timeout').all([]) as Array<Record<string, number>>

    expect(Object.values(rows[0]!)[0]).toBe(5000)
    database.close()
  })
})
