import { ConfigRepository } from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import { Container } from '@orieljs/container'
import { Application } from '@orieljs/foundation'
import { SessionManager, SessionServiceProvider } from '@orieljs/session'
import { afterEach, expect, test, vi } from 'vitest'

afterEach(() => {
  Container.setInstance(undefined)
  vi.restoreAllMocks()
})

async function makeApp(): Promise<Application> {
  const app = new Application('/srv/app')
  app.instance(ConfigRepository, new Repository({}))
  await app.register(SessionServiceProvider)
  await app.boot()
  return app
}

test('the app\'s shutdown closes the session\'s redis connection', async () => {
  const app = await makeApp()
  const disconnect = vi.spyOn(app.make(SessionManager), 'disconnect')
  await app.shutdown()
  expect(disconnect).toHaveBeenCalledOnce()
})

test('a session manager that was never used is not built just to be closed', async () => {
  const app = await makeApp()
  await app.shutdown()
  expect(app.resolved(SessionManager)).toBe(false)
})
