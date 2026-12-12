import type { CacheRepository, Lock } from '@orieljs/contracts'
import { GenericLock } from './locks/GenericLock'
import { TagsNotSupportedError } from './errors'
import type { Store } from './Store'

export type LockFactory = (store: Store, name: string, seconds: number | undefined, owner: string | undefined) => Lock

export const defaultLockFactory: LockFactory = (store, name, seconds, owner) => new GenericLock(store, name, seconds, owner)

/** Implements the full CacheRepository API over any Store, the way Illuminate\Cache\Repository wraps a Store. */
export class Repository implements CacheRepository {
  constructor(
    protected readonly store: Store,
    private readonly lockFactory: LockFactory = defaultLockFactory,
  ) {}

  async get<T = unknown>(key: string, defaultValue?: T | (() => T)): Promise<T | undefined> {
    const value = await this.store.get(key)
    if (value !== undefined) return value as T
    return typeof defaultValue === 'function' ? (defaultValue as () => T)() : defaultValue
  }

  async many<T = unknown>(keys: string[]): Promise<Record<string, T | undefined>> {
    const found = await this.store.many(keys)
    const result: Record<string, T | undefined> = {}
    for (const key of keys) result[key] = found[key] as T | undefined
    return result
  }

  async has(key: string): Promise<boolean> {
    return (await this.store.get(key)) !== undefined
  }

  async missing(key: string): Promise<boolean> {
    return !(await this.has(key))
  }

  async put(key: string, value: unknown, ttlSeconds?: number): Promise<boolean> {
    if (ttlSeconds !== undefined && ttlSeconds <= 0) {
      await this.store.forget(key)
      return true
    }
    if (ttlSeconds === undefined) return this.store.putForever(key, value)
    return this.store.put(key, value, ttlSeconds)
  }

  async add(key: string, value: unknown, ttlSeconds?: number): Promise<boolean> {
    if (ttlSeconds !== undefined && ttlSeconds <= 0) return false
    return this.store.add(key, value, ttlSeconds)
  }

  async touch(key: string, ttlSeconds: number): Promise<boolean> {
    if (ttlSeconds <= 0) return this.store.forget(key)
    return this.store.touch(key, ttlSeconds)
  }

  increment(key: string, by = 1): Promise<number> {
    return this.store.increment(key, by)
  }

  decrement(key: string, by = 1): Promise<number> {
    return this.store.decrement(key, by)
  }

  forever(key: string, value: unknown): Promise<boolean> {
    return this.store.putForever(key, value)
  }

  async pull<T = unknown>(key: string, defaultValue?: T): Promise<T | undefined> {
    const value = await this.get<T>(key)
    await this.forget(key)
    return value === undefined ? defaultValue : value
  }

  forget(key: string): Promise<boolean> {
    return this.store.forget(key)
  }

  flush(): Promise<boolean> {
    return this.store.flush()
  }

  async remember<T>(key: string, ttlSeconds: number, callback: () => T | Promise<T>): Promise<T> {
    const cached = await this.get<T>(key)
    if (cached !== undefined) return cached
    const value = await callback()
    if (value !== undefined) await this.put(key, value, ttlSeconds)
    return value
  }

  async rememberForever<T>(key: string, callback: () => T | Promise<T>): Promise<T> {
    const cached = await this.get<T>(key)
    if (cached !== undefined) return cached
    const value = await callback()
    if (value !== undefined) await this.forever(key, value)
    return value
  }

  lock(name: string, seconds?: number, owner?: string): Lock {
    // Laravel's semantics: 0 (and anything <= 0) seconds means "no expiry", exactly like `undefined`. Locks are
    // always positive-duration in practice, but callers that compute `uniqueFor ?? 0` (Bus's UniqueLock, for
    // example) need `lock(key, 0)` to behave the same as `lock(key)`, not to expire immediately.
    const normalizedSeconds = seconds !== undefined && seconds <= 0 ? undefined : seconds
    return this.lockFactory(this.store, name, normalizedSeconds, owner)
  }

  tags(_names: string | string[]): CacheRepository {
    throw new TagsNotSupportedError(this.store.constructor.name)
  }
}
