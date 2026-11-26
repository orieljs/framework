import { ConfigRepository, DatabaseManager, type DatabaseConnection } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { CacheManager, MemoryStore, Repository, resolveRedisConfig, UnknownCacheDriverError, UnknownCacheStoreError } from '@orieljs/cache'
import { beforeEach, describe, expect, test } from 'vitest'
import { FakeDatabaseManager } from './support/FakeDatabase'

class MemoryConfig implements ConfigRepository {
  constructor(private items: Record<string, unknown> = {}) {}
  has(k: string) { return k in this.items }
  get<T>(k: string, d?: T) { return (this.items[k] ?? d) as T }
  set(k: string | Record<string, unknown>, v?: unknown) { if (typeof k === 'string') this.items[k] = v; else Object.assign(this.items, k) }
  push() {}
  all() { return this.items }
}

const config = (extraStores: Record<string, unknown> = {}) =>
  new MemoryConfig({
    cache: {
      default: 'memory',
      prefix: '',
      stores: { memory: { driver: 'memory' }, array: { driver: 'array' }, ...extraStores },
    },
  })

let container: Container

beforeEach(() => {
  container = new Container()
})

describe('store()', () => {
  test('resolves the default store from config, and caches the instance per name', () => {
    container.instance(ConfigRepository, config())
    const manager = new CacheManager(container)
    expect(manager.store()).toBe(manager.store('memory'))
  })

  test('an unconfigured store name throws UnknownCacheStoreError', () => {
    container.instance(ConfigRepository, config())
    const manager = new CacheManager(container)
    expect(() => manager.store('nope')).toThrow(UnknownCacheStoreError)
  })

  test('a configured store with an unregistered driver throws UnknownCacheDriverError', () => {
    container.instance(ConfigRepository, config({ weird: { driver: 'carrier-pigeon' } }))
    const manager = new CacheManager(container)
    expect(() => manager.store('weird')).toThrow(UnknownCacheDriverError)
  })
})

describe('extend()', () => {
  test('registers a custom driver factory', async () => {
    container.instance(ConfigRepository, config({ custom: { driver: 'custom' } }))
    const manager = new CacheManager(container)
    let built = 0
    manager.extend('custom', () => {
      built++
      return new Repository(new MemoryStore())
    })
    const store = manager.store('custom')
    expect(built).toBe(1)
    await store.put('x', 1, 60)
    expect(await store.get('x')).toBe(1)
  })
})

describe('CacheManager delegates CacheRepository to the default store', () => {
  test('get/put/forget go through store()', async () => {
    container.instance(ConfigRepository, config())
    const manager = new CacheManager(container)
    await manager.put('greeting', 'hi', 60)
    expect(await manager.get('greeting')).toBe('hi')
    expect(await manager.forget('greeting')).toBe(true)
  })

  test('tags() on the default (memory) store still throws', () => {
    container.instance(ConfigRepository, config())
    const manager = new CacheManager(container)
    expect(() => manager.tags('x')).toThrow(/does not support tags/)
  })
})

describe('database driver', () => {
  test('resolves the connection through DatabaseManager, lazily', () => {
    let resolved = false
    const fakeConnection = {} as DatabaseConnection
    const fakeManager: DatabaseManager = {
      connection: () => {
        resolved = true
        return fakeConnection
      },
      disconnect: async () => {},
      disconnectAll: async () => {},
      getName: () => 'fake',
      getDriverName: () => 'sqlite',
      table: () => {
        throw new Error('not used in this test')
      },
      select: async () => [],
      statement: async () => {},
      transaction: async (fn) => fn(fakeConnection),
      beginTransaction: async () => {},
      commit: async () => {},
      rollBack: async () => {},
      transactionLevel: () => 0,
      afterCommit: async (callback: () => unknown) => void (await callback()),
    }
    container.instance(ConfigRepository, config({ database: { driver: 'database', table: 'cache', lockTable: 'cache_locks' } }))
    container.instance(DatabaseManager, fakeManager)
    const manager = new CacheManager(container)
    expect(resolved).toBe(false) // constructing the manager must not touch the database yet
    manager.store('database')
    expect(resolved).toBe(true)
  })
})

describe('database driver locks', () => {
  test('lock names use the cache prefix, so two prefixes never collide', async () => {
    const db = new FakeDatabaseManager()
    container.instance(
      ConfigRepository,
      config({
        one: { driver: 'database', prefix: 'one_' },
        two: { driver: 'database', prefix: 'two_' },
      }),
    )
    container.instance(DatabaseManager, db)
    const manager = new CacheManager(container)
    expect(await manager.store('one').lock('deploy', 10, 'a').get()).toBe(true)
    expect(await manager.store('two').lock('deploy', 10, 'b').get()).toBe(true)
    expect(await db.table('cache_locks').where('key', 'one_deploy').first()).toMatchObject({ owner: 'a' })
    expect(await db.table('cache_locks').where('key', 'two_deploy').first()).toMatchObject({ owner: 'b' })
  })
})

describe('resolveRedisConfig (U3: redis config lives in database.redis, like Session and Queue)', () => {
  test('an inline url on the store config wins, no database.redis lookup needed', () => {
    const lookup = () => { throw new Error('should not be called') }
    expect(resolveRedisConfig({ driver: 'redis', url: 'redis://inline:6379' }, lookup)).toEqual({
      driver: 'redis',
      url: 'redis://inline:6379',
    })
  })

  test('an inline client on the store config wins too', () => {
    const client = {}
    const lookup = () => { throw new Error('should not be called') }
    expect(resolveRedisConfig({ driver: 'redis', client }, lookup)).toEqual({ driver: 'redis', client })
  })

  test('a string client (a driver name such as "ioredis") is not an inline client: still falls back', () => {
    const lookup = () => ({ host: '10.0.0.5' })
    expect(resolveRedisConfig({ driver: 'redis', client: 'ioredis' }, lookup)).toEqual({
      driver: 'redis',
      client: 'ioredis',
      host: '10.0.0.5',
    })
  })

  test('with no inline url/client, falls back to database.redis.<connection ?? "default">', () => {
    const seen: string[] = []
    const lookup = (name: string) => {
      seen.push(name)
      return { host: '10.0.0.5', port: 6380 }
    }
    expect(resolveRedisConfig({ driver: 'redis' }, lookup)).toEqual({ driver: 'redis', host: '10.0.0.5', port: 6380 })
    expect(seen).toEqual(['default'])

    expect(resolveRedisConfig({ driver: 'redis', connection: 'cache' }, lookup)).toEqual({
      driver: 'redis',
      host: '10.0.0.5',
      port: 6380,
      connection: 'cache',
    })
    expect(seen).toEqual(['default', 'cache'])
  })
})
