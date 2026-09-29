import { CacheManager as CacheManagerToken, ConfigRepository } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import { Cache, CacheManager, CacheServiceProvider } from '@orieljs/cache'
import { afterEach, expect, test } from 'vitest'

afterEach(() => Container.setInstance(undefined))

test('registers a CacheManager singleton and merges config/cache defaults', async () => {
  const app = new Application('/tmp/oriel-cache-test')
  app.instance(ConfigRepository, new Repository({}))
  await app.register(CacheServiceProvider)
  await app.boot()

  const manager = app.make(CacheManagerToken)
  expect(manager).toBeInstanceOf(CacheManager)
  expect(app.make(CacheManagerToken)).toBe(manager) // singleton

  const config = app.make(ConfigRepository)
  expect(config.get('cache.default')).toBe('database')
  expect(config.get('cache.stores.file.path')).toBe(app.storagePath('framework/cache/data'))
  expect(config.get('cache.stores.memory.driver')).toBe('memory')
  expect(config.get('cache.stores.database.lockTable')).toBe('cache_locks')
  expect(config.get('cache.prefix')).toBe('')
  // Its own redis connection (database.redis.cache, a separate db), so flush() never touches Queue or Session keys.
  expect(config.get('cache.stores.redis')).toEqual({ driver: 'redis', connection: 'cache' })
})

test('app-provided config wins over the package defaults (mergeConfigFrom, shallow)', async () => {
  const app = new Application('/tmp/oriel-cache-test')
  app.instance(ConfigRepository, new Repository({ cache: { default: 'redis' } }))
  await app.register(CacheServiceProvider)

  const config = app.make(ConfigRepository)
  expect(config.get('cache.default')).toBe('redis')
  expect(config.get('cache.stores.database.table')).toBe('cache') // package default still filled in
})

test('the manager actually caches, resolved through a real Application', async () => {
  const app = new Application('/tmp/oriel-cache-test')
  app.instance(ConfigRepository, new Repository({ cache: { default: 'memory' } }))
  await app.register(CacheServiceProvider)
  await app.boot()
  Container.setInstance(app)

  await Cache.put('x', 'hi', 60)
  expect(await Cache.get('x')).toBe('hi')
})
