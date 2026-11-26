import { ConfigRepository, QueueManager as QueueManagerToken } from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import { Container } from '@orieljs/container'
import { Application } from '@orieljs/foundation'
import { QueueManager, QueueServiceProvider } from '@orieljs/queue'
import { afterEach, expect, test, vi } from 'vitest'

afterEach(() => {
  Container.setInstance(undefined)
  vi.restoreAllMocks()
})

const REDIS_URL = process.env.REDIS_URL

async function makeApp(): Promise<Application> {
  const app = new Application('/srv/app')
  app.instance(
    ConfigRepository,
    new Repository({ queue: { default: 'sync', connections: { sync: { driver: 'sync' }, redis: { driver: 'redis', url: REDIS_URL, queue: 'shutdown-probe' } } } }),
  )
  await app.register(QueueServiceProvider)
  await app.boot()
  return app
}

test('the app\'s shutdown closes the queue connections it opened', async () => {
  const app = await makeApp()
  const manager = app.make(QueueManagerToken) as QueueManager
  const disconnectAll = vi.spyOn(manager, 'disconnectAll')
  await app.shutdown()
  expect(disconnectAll).toHaveBeenCalledOnce()
})

test('a queue manager that was never used is not built just to be closed', async () => {
  const app = await makeApp()
  await app.shutdown()
  expect(app.resolved(QueueManagerToken)).toBe(false)
})

test.skipIf(!REDIS_URL)('a redis queue connection is quit', async () => {
  const app = await makeApp()
  const queue = app.make(QueueManagerToken).connection('redis')
  await queue.size('shutdown-probe')
  const client = await (queue as unknown as { redis(): Promise<{ status: string }> }).redis()
  expect(client.status).toBe('ready')
  await app.shutdown()
  // quit() resolves on the server's reply; the socket closes just after.
  await vi.waitFor(() => expect(client.status).toBe('end'))
})
