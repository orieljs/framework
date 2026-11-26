import { CacheManager as CacheManagerToken, ConfigRepository } from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import { Container } from '@orieljs/container'
import { Application } from '@orieljs/foundation'
import { CacheManager, CacheServiceProvider, makeRedisClient, MemoryStore, Repository as CacheRepository } from '@orieljs/cache'
import { afterEach, expect, test, vi } from 'vitest'

afterEach(() => Container.setInstance(undefined))

const REDIS_URL = process.env.REDIS_URL

/**
 * Just what the redis store and the closer touch of an ioredis client. Like ioredis, quit() resolves on the server's
 * reply while the client still reads 'ready'; the connection closes ('end') a moment later.
 */
function fakeRedis(status = 'ready') {
  const onEnd: (() => void)[] = []
  const end = () => {
    client.status = 'end'
    for (const listener of onEnd.splice(0)) listener()
  }
  const client = {
    status,
    quits: 0,
    disconnects: 0,
    async quit() {
      client.quits++
      setTimeout(end)
      return 'OK'
    },
    disconnect() {
      client.disconnects++
      end()
    },
    once(event: string, listener: () => void) {
      if (event === 'end') onEnd.push(listener)
      return client
    },
  }
  return client
}

/** A store driver whose disconnect() throws the given error. */
const failingStore = (error: Error) => () =>
  Object.assign(new CacheRepository(new MemoryStore()), {
    disconnect(): Promise<void> {
      throw error
    },
  })

async function makeApp(stores: Record<string, unknown>): Promise<Application> {
  const app = new Application('/srv/app')
  app.instance(ConfigRepository, new Repository({ cache: { default: 'array', stores: { array: { driver: 'array' }, ...stores } } }))
  await app.register(CacheServiceProvider)
  await app.boot()
  return app
}

test('the app\'s shutdown quits the redis client of every redis store it used, and only those', async () => {
  const first = fakeRedis()
  const second = fakeRedis()
  const unused = fakeRedis()
  const app = await makeApp({
    sessions: { driver: 'redis', client: first },
    limits: { driver: 'redis', client: second },
    idle: { driver: 'redis', client: unused },
  })
  const manager = app.make(CacheManagerToken)
  manager.store('sessions')
  manager.store('limits')
  manager.store('array')
  await app.shutdown()
  expect([first.quits, second.quits, unused.quits]).toEqual([1, 1, 0])
})

test('CacheManager.disconnectAll(): a client never connected is dropped, a closed one left alone, the stores forgotten', async () => {
  const waiting = fakeRedis('wait')
  const closed = fakeRedis('end')
  const shared = fakeRedis()
  const app = await makeApp({
    lazy: { driver: 'redis', client: waiting },
    gone: { driver: 'redis', client: closed },
    one: { driver: 'redis', client: shared },
    two: { driver: 'redis', client: shared },
  })
  const manager = app.make(CacheManagerToken) as CacheManager
  const lazy = manager.store('lazy')
  for (const name of ['gone', 'one', 'two']) manager.store(name)
  await manager.disconnectAll()
  expect([waiting.quits, waiting.disconnects, closed.quits, closed.disconnects, shared.quits]).toEqual([0, 1, 0, 0, 1])
  expect(manager.store('lazy')).not.toBe(lazy)
})

test('a shared client connected again after it closed is quit again', async () => {
  const shared = fakeRedis()
  const app = await makeApp({ one: { driver: 'redis', client: shared }, two: { driver: 'redis', client: shared } })
  const manager = app.make(CacheManagerToken) as CacheManager
  for (const name of ['one', 'two']) manager.store(name)
  await manager.disconnectAll()
  await vi.waitFor(() => expect(shared.status).toBe('end'))
  shared.status = 'ready'
  for (const name of ['one', 'two']) manager.store(name)
  await manager.disconnectAll()
  expect(shared.quits).toBe(2)
})

test('a store that fails to close does not keep the others open, and disconnectAll() rejects with its error', async () => {
  const boom = new Error('the boom store failed to close')
  const client = fakeRedis()
  const app = await makeApp({ boom: { driver: 'boom' }, redis: { driver: 'redis', client } })
  const manager = app.make(CacheManagerToken) as CacheManager
  manager.extend('boom', failingStore(boom))
  manager.store('boom')
  const redis = manager.store('redis')
  await expect(manager.disconnectAll()).rejects.toBe(boom)
  expect(client.quits).toBe(1)
  expect(manager.store('redis')).not.toBe(redis)
})

test('several stores failing to close: disconnectAll() rejects with an AggregateError of their errors', async () => {
  const first = new Error('the first store failed to close')
  const second = new Error('the second store failed to close')
  const app = await makeApp({ first: { driver: 'first' }, second: { driver: 'second' } })
  const manager = app.make(CacheManagerToken) as CacheManager
  manager.extend('first', failingStore(first))
  manager.extend('second', failingStore(second))
  manager.store('first')
  manager.store('second')
  const error = await manager.disconnectAll().catch((e: unknown) => e)
  expect(error).toBeInstanceOf(AggregateError)
  expect((error as AggregateError).errors).toEqual([first, second])
})

test('a cache manager that was never used is not built just to be closed', async () => {
  const app = await makeApp({})
  await app.shutdown()
  expect(app.resolved(CacheManagerToken)).toBe(false)
})

test.skipIf(!REDIS_URL)('a real redis store\'s connection is quit, and the next use connects again', async () => {
  const app = await makeApp({ redis: { driver: 'redis', url: REDIS_URL, prefix: 'shutdown-probe:' } })
  const manager = app.make(CacheManagerToken) as CacheManager
  await manager.store('redis').put('key', 'value', 10)
  await manager.disconnectAll()
  expect(await manager.store('redis').get('key')).toBe('value')
  await manager.store('redis').forget('key')
  await app.shutdown()
})

test.skipIf(!REDIS_URL)('two real redis stores sharing one client: it is quit once, without an error', async () => {
  const shared = await makeRedisClient({ url: REDIS_URL })
  const app = await makeApp({
    one: { driver: 'redis', client: shared, prefix: 'shutdown-probe:one:' },
    two: { driver: 'redis', client: shared, prefix: 'shutdown-probe:two:' },
  })
  const manager = app.make(CacheManagerToken) as CacheManager
  for (const name of ['one', 'two']) expect(await manager.store(name).get('key')).toBeUndefined()
  expect(shared.status).toBe('ready')
  await expect(manager.disconnectAll()).resolves.toBeUndefined()
  // quit() resolves on the server's reply; the socket closes just after.
  await vi.waitFor(() => expect(shared.status).toBe('end'))
})
