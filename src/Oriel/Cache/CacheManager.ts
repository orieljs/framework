import type { CacheRepository, Container } from '@orieljs/contracts'
import { CacheManager as CacheManagerToken, ConfigRepository, DatabaseManager } from '@orieljs/contracts'
import { UnknownCacheDriverError, UnknownCacheStoreError } from './errors'
import { DatabaseLock } from './locks/DatabaseLock'
import { Repository } from './Repository'
import { DatabaseStore } from './stores/DatabaseStore'
import { FileStore } from './stores/FileStore'
import { MemoryStore } from './stores/MemoryStore'
import type { Redis } from 'ioredis'
import { makeRedisClient, RedisStore } from './stores/RedisStore'
import { RedisRepository } from './stores/RedisRepository'

type StoreConfig = Record<string, unknown>
type Driver = (config: StoreConfig) => CacheRepository

/**
 * Resolves the ioredis config for the `redis` cache driver, as a pure function so the fallback logic is testable
 * without a real redis connection. An inline `url` or client instance on `cache.stores.redis` wins and is passed straight
 * through; otherwise this falls back to `database.redis.<connection ?? 'default'>` (U3, Laravel's own
 * convention) — Session and Queue's redis connections resolve the exact same way, so one `database.redis`
 * config block covers every component that needs redis.
 */
export function resolveRedisConfig(cfg: StoreConfig, lookupDatabaseRedis: (connectionName: string) => StoreConfig): StoreConfig {
  const hasClient = typeof cfg.client === 'object' && cfg.client !== null
  if (cfg.url !== undefined || hasClient) return cfg
  const connectionName = (cfg.connection as string | undefined) ?? 'default'
  return { ...lookupDatabaseRedis(connectionName), ...cfg }
}

interface CacheConfig {
  default: string
  prefix?: string
  stores: Record<string, StoreConfig>
}

export class CacheManager implements CacheManagerToken {
  private readonly stores = new Map<string, CacheRepository>()
  private readonly drivers = new Map<string, Driver>()

  constructor(private readonly container: Container) {
    this.drivers.set('memory', (cfg) => new Repository(new MemoryStore(this.str(cfg.prefix), cfg.maxItems as number | undefined)))
    this.drivers.set('array', (cfg) => new Repository(new MemoryStore(this.str(cfg.prefix))))
    this.drivers.set('file', (cfg) => new Repository(new FileStore(cfg.path as string, this.str(cfg.prefix))))
    this.drivers.set('database', (cfg) => this.buildDatabaseStore(cfg))
    this.drivers.set('redis', (cfg) => this.buildRedisStore(cfg))
  }

  private str(value: unknown): string {
    return typeof value === 'string' ? value : ''
  }

  private cacheConfig(): CacheConfig {
    return this.container.make(ConfigRepository).get<CacheConfig>('cache', { default: 'database', stores: {} })
  }

  private buildDatabaseStore(cfg: StoreConfig): CacheRepository {
    const connection = this.container.make(DatabaseManager).connection(cfg.connection as string | undefined)
    const table = (cfg.table as string | undefined) ?? 'cache'
    const lockTable = (cfg.lockTable as string | undefined) ?? 'cache_locks'
    const prefix = this.str(cfg.prefix)
    const store = new DatabaseStore(connection, table, prefix)
    // Lock names carry the store's prefix, like every cache key (and like Laravel's DatabaseStore::lock()).
    return new Repository(store, (_store, name, seconds, owner) => new DatabaseLock(connection, lockTable, prefix + name, seconds, owner))
  }

  private buildRedisStore(cfg: StoreConfig): CacheRepository {
    const resolved = resolveRedisConfig(cfg, (connectionName) =>
      this.container.make(ConfigRepository).get<StoreConfig>(`database.redis.${connectionName}`, {}),
    )
    // A prebuilt client is used as it is; any other is made at the store's first command, so ioredis is only imported
    // by an app that uses it.
    const client = typeof resolved.client === 'object' && resolved.client !== null ? (resolved.client as Redis) : undefined
    const store = new RedisStore(client ?? (() => makeRedisClient(resolved)), this.str(cfg.prefix))
    return new RedisRepository(store)
  }

  store(name?: string): CacheRepository {
    const cacheConfig = this.cacheConfig()
    const storeName = name ?? cacheConfig.default
    let repository = this.stores.get(storeName)
    if (!repository) {
      const storeConfig = cacheConfig.stores[storeName]
      if (!storeConfig) throw new UnknownCacheStoreError(storeName)
      const driverName = storeConfig.driver as string | undefined
      const driver = driverName ? this.drivers.get(driverName) : undefined
      if (!driver) throw new UnknownCacheDriverError(String(driverName))
      repository = driver({ ...storeConfig, prefix: storeConfig.prefix ?? cacheConfig.prefix ?? '' })
      this.stores.set(storeName, repository)
    }
    return repository
  }

  /**
   * Closes the redis clients of the stores resolved so far and forgets the stores, so the next use builds them again
   * (the app's shutdown calls it). Stores without a connection to close are only forgotten. A store that fails to
   * close doesn't keep the others open: all are closed, then its error is thrown (several: an AggregateError).
   */
  async disconnectAll(): Promise<void> {
    const stores = [...this.stores.values()]
    this.stores.clear()
    const results = await Promise.allSettled(
      stores.map(async (store) => (store as CacheRepository & { disconnect?(): Promise<void> }).disconnect?.()),
    )
    // A set: two stores sharing a client whose QUIT failed report that one error once.
    const errors = [...new Set(results.flatMap((result) => (result.status === 'rejected' ? [result.reason as unknown] : [])))]
    if (errors.length === 1) throw errors[0]
    if (errors.length > 1) throw new AggregateError(errors, `${errors.length} cache stores failed to close.`)
  }

  extend(driver: string, factory: Driver): void {
    this.drivers.set(driver, factory)
  }

  get<T = unknown>(key: string, defaultValue?: T | (() => T)): Promise<T | undefined> {
    return defaultValue === undefined ? this.store().get<T>(key) : this.store().get<T>(key, defaultValue)
  }
  many<T = unknown>(keys: string[]): Promise<Record<string, T | undefined>> {
    return this.store().many<T>(keys)
  }
  has(key: string): Promise<boolean> {
    return this.store().has(key)
  }
  missing(key: string): Promise<boolean> {
    return this.store().missing(key)
  }
  put(key: string, value: unknown, ttlSeconds?: number): Promise<boolean> {
    return this.store().put(key, value, ttlSeconds)
  }
  add(key: string, value: unknown, ttlSeconds?: number): Promise<boolean> {
    return this.store().add(key, value, ttlSeconds)
  }
  increment(key: string, by?: number): Promise<number> {
    return this.store().increment(key, by)
  }

  touch(key: string, ttlSeconds: number): Promise<boolean> {
    return this.store().touch(key, ttlSeconds)
  }
  decrement(key: string, by?: number): Promise<number> {
    return this.store().decrement(key, by)
  }
  forever(key: string, value: unknown): Promise<boolean> {
    return this.store().forever(key, value)
  }
  pull<T = unknown>(key: string, defaultValue?: T): Promise<T | undefined> {
    return this.store().pull<T>(key, defaultValue)
  }
  forget(key: string): Promise<boolean> {
    return this.store().forget(key)
  }
  flush(): Promise<boolean> {
    return this.store().flush()
  }
  remember<T>(key: string, ttlSeconds: number, callback: () => T | Promise<T>): Promise<T> {
    return this.store().remember(key, ttlSeconds, callback)
  }
  rememberForever<T>(key: string, callback: () => T | Promise<T>): Promise<T> {
    return this.store().rememberForever(key, callback)
  }
  lock(name: string, seconds?: number, owner?: string) {
    return this.store().lock(name, seconds, owner)
  }
  tags(names: string | string[]): CacheRepository {
    return this.store().tags(names)
  }
}
