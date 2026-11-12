import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Repository } from '@orieljs/config'
import type { Application } from '@orieljs/contracts'
import { DatabaseMigrations, RefreshDatabase, RefreshDatabaseState } from '@orieljs/testing'
import { afterEach, beforeEach, expect, test } from 'vitest'

let base: string
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'oriel-own-db-'))
  RefreshDatabaseState.migrated = false
})
afterEach(() => rmSync(base, { recursive: true, force: true }))

/** An app whose default connection is `connection`; it has no console, so a trait that got as far as a command would fail differently. */
const appWith = (connection: Record<string, unknown>) =>
  ({
    make: () => new Repository({ database: { default: 'main', connections: { main: connection } } }),
    basePath: (path = '') => join(base, path),
  }) as unknown as Application

const refreshing = (connection: Record<string, unknown>) => RefreshDatabase.setUp({ app: appWith(connection) } as never)

test("RefreshDatabase refuses the database the app's .env points at, whatever the test config says", async () => {
  writeFileSync(join(base, '.env'), 'DB_URL=postgres://app:secret@prod.example.com:5432/app\n')

  await expect(refreshing({ driver: 'pgsql', url: 'postgres://app:secret@prod.example.com/app' })).rejects.toThrow(
    "RefreshDatabase would empty the app's own database (pgsql at prod.example.com:5432/app, from .env).",
  )
})

test('so does DatabaseMigrations, and a database written as host and port counts the same', async () => {
  writeFileSync(join(base, '.env'), 'DB_CONNECTION=mysql\nDB_HOST=localhost\nDB_DATABASE=shop\n')

  await expect(DatabaseMigrations.setUp({ app: appWith({ driver: 'mysql', host: '127.0.0.1', port: 3306, database: 'shop' }) } as never)).rejects.toThrow(
    "would empty the app's own database (mysql at 127.0.0.1:3306/shop, from .env)",
  )
})

test('a database of its own passes the check', async () => {
  writeFileSync(join(base, '.env'), 'DB_URL=postgres://app@127.0.0.1/app\n')

  await expect(refreshing({ driver: 'pgsql', url: 'postgres://app@127.0.0.1/app_test' })).rejects.not.toThrow("the app's own database")
})
