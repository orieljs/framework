import { ConfigRepository, DatabaseManager } from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import { Container } from '@orieljs/container'
import { DatabaseServiceProvider } from '@orieljs/database'
import { Application } from '@orieljs/foundation'
import { afterEach, expect, test, vi } from 'vitest'

afterEach(() => {
  Container.setInstance(undefined)
  vi.restoreAllMocks()
})

async function makeApp(): Promise<Application> {
  const app = new Application('/srv/app')
  app.instance(ConfigRepository, new Repository({ database: { default: 'sqlite', connections: { sqlite: { driver: 'sqlite', database: ':memory:' } } } }))
  await app.register(DatabaseServiceProvider)
  await app.boot()
  return app
}

test('the app\'s shutdown closes every database connection it opened', async () => {
  const app = await makeApp()
  const db = app.make(DatabaseManager)
  await db.connection().select('select 1')
  const disconnectAll = vi.spyOn(db, 'disconnectAll')
  await app.shutdown()
  expect(disconnectAll).toHaveBeenCalledOnce()
})

test('a database manager that was never used is not built just to be closed', async () => {
  const app = await makeApp()
  await app.shutdown()
  expect(app.resolved(DatabaseManager)).toBe(false)
})
