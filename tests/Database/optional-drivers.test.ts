import { MissingPackageError } from '@orieljs/support'
import { describe, expect, test, vi } from 'vitest'
import { createDialect } from '../../src/Oriel/Database/Connectors/dialect'
import { openSqlite } from '../../src/Oriel/Database/Connectors/SqliteDatabase'
import { isBun } from '../../src/Oriel/Database/runtime'

vi.mock('@orieljs/support', async (original) => ({
  ...(await original<typeof import('@orieljs/support')>()),
  importOptional: vi.fn(async (packageName: string, neededFor: string) => {
    const { MissingPackageError: Missing } = await vi.importActual<typeof import('@orieljs/support')>('@orieljs/support')
    throw new Missing(packageName, neededFor, `npm install ${packageName}`)
  }),
}))

describe('the database drivers load through importOptional()', () => {
  test.skipIf(isBun())('the sqlite connection, on Node', async () => {
    await expect(openSqlite(':memory:')).rejects.toMatchObject({ name: 'MissingPackageError', packageName: 'better-sqlite3', neededFor: 'The sqlite connection' })
  })

  test('the pgsql connection', async () => {
    const driver = createDialect({ driver: 'pgsql', database: 'x' } as never).createDriver()

    await expect(driver.init()).rejects.toMatchObject({ name: 'MissingPackageError', packageName: 'pg', neededFor: 'The pgsql connection' })
  })

  test('the mysql connection', async () => {
    const driver = createDialect({ driver: 'mysql', database: 'x' } as never).createDriver()

    await expect(driver.init()).rejects.toMatchObject({ name: 'MissingPackageError', packageName: 'mysql2', neededFor: 'The mysql connection' })
  })
})

test('MissingPackageError is an Error', () => {
  expect(new MissingPackageError('a', 'b', 'c')).toBeInstanceOf(Error)
})
