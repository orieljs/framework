import { randomUUID } from 'node:crypto'
import type { CacheManager, CacheRepository, Lock } from '@orieljs/contracts'

interface Entry {
  value: unknown
  expiresAt?: number
}

interface HeldLock {
  owner: string
  /** Unix ms; undefined = never expires. */
  expiresAt?: number
}

/** Honours the lock TTL like Cache's stores: `seconds` undefined = forever, else it expires after `seconds` (0 = at once). */
class FakeLock implements Lock {
  constructor(
    private readonly locks: Map<string, HeldLock>,
    private readonly name: string,
    private readonly ownerId: string,
    private readonly seconds: number | undefined,
  ) {}

  get(): Promise<boolean>
  get<T>(callback: () => T | Promise<T>): Promise<T | false>
  async get<T>(callback?: () => T | Promise<T>): Promise<boolean | T | false> {
    const held = this.locks.get(this.name)
    if (held && (held.expiresAt === undefined || held.expiresAt > Date.now())) return false
    this.locks.set(this.name, { owner: this.ownerId, expiresAt: this.seconds === undefined ? undefined : Date.now() + this.seconds * 1000 })
    if (!callback) return true
    try {
      return await callback()
    } finally {
      await this.release()
    }
  }

  async block<T>(_seconds: number, callback?: () => T | Promise<T>): Promise<T | true> {
    const acquired = await this.get()
    if (!acquired) throw new Error('lock timeout')
    if (!callback) return true
    try {
      return await callback()
    } finally {
      await this.release()
    }
  }

  async release(): Promise<boolean> {
    if (this.locks.get(this.name)?.owner !== this.ownerId) return false
    this.locks.delete(this.name)
    return true
  }

  async forceRelease(): Promise<void> {
    this.locks.delete(this.name)
  }

  owner(): string {
    return this.ownerId
  }
}

/** A tiny in-memory CacheManager for Queue/Bus tests (never imports @orieljs/cache). One map per store name. */
export class FakeCache implements CacheManager {
  readonly entries = new Map<string, Entry>()
  readonly locks = new Map<string, HeldLock>()
  private readonly stores = new Map<string, FakeCache>()

  store(name?: string): CacheRepository {
    if (name === undefined) return this
    let store = this.stores.get(name)
    if (!store) this.stores.set(name, (store = new FakeCache()))
    return store
  }

  extend(): void {}

  get<T = unknown>(key: string): Promise<T | undefined>
  get<T>(key: string, defaultValue: T | (() => T)): Promise<T>
  async get<T>(key: string, defaultValue?: T | (() => T)): Promise<T | undefined> {
    const entry = this.entries.get(key)
    if (entry && (entry.expiresAt === undefined || entry.expiresAt > Date.now())) return entry.value as T
    return typeof defaultValue === 'function' ? (defaultValue as () => T)() : defaultValue
  }

  async many<T = unknown>(keys: string[]): Promise<Record<string, T | undefined>> {
    const out: Record<string, T | undefined> = {}
    for (const key of keys) out[key] = await this.get<T>(key)
    return out
  }

  async has(key: string): Promise<boolean> {
    return (await this.get(key)) !== undefined
  }

  async missing(key: string): Promise<boolean> {
    return !(await this.has(key))
  }

  async put(key: string, value: unknown, ttlSeconds?: number): Promise<boolean> {
    this.entries.set(key, { value, expiresAt: ttlSeconds === undefined ? undefined : Date.now() + ttlSeconds * 1000 })
    return true
  }

  async add(key: string, value: unknown, ttlSeconds?: number): Promise<boolean> {
    if (await this.has(key)) return false
    return this.put(key, value, ttlSeconds)
  }

  async increment(key: string, by = 1): Promise<number> {
    const next = Number((await this.get(key)) ?? 0) + by
    await this.put(key, next)
    return next
  }

  decrement(key: string, by = 1): Promise<number> {
    return this.increment(key, -by)
  }

  async touch(key: string, ttlSeconds: number): Promise<boolean> {
    if (!(await this.has(key))) return false
    this.entries.get(key)!.expiresAt = Date.now() + ttlSeconds * 1000
    return true
  }

  forever(key: string, value: unknown): Promise<boolean> {
    return this.put(key, value)
  }

  async pull<T = unknown>(key: string, defaultValue?: T): Promise<T | undefined> {
    const value = await this.get<T>(key)
    this.entries.delete(key)
    return value ?? defaultValue
  }

  async forget(key: string): Promise<boolean> {
    return this.entries.delete(key)
  }

  async flush(): Promise<boolean> {
    this.entries.clear()
    return true
  }

  async remember<T>(key: string, ttlSeconds: number, callback: () => T | Promise<T>): Promise<T> {
    const existing = await this.get<T>(key)
    if (existing !== undefined) return existing
    const value = await callback()
    await this.put(key, value, ttlSeconds)
    return value
  }

  async rememberForever<T>(key: string, callback: () => T | Promise<T>): Promise<T> {
    const existing = await this.get<T>(key)
    if (existing !== undefined) return existing
    const value = await callback()
    await this.forever(key, value)
    return value
  }

  lock(name: string, seconds?: number, owner?: string): Lock {
    return new FakeLock(this.locks, name, owner ?? randomUUID(), seconds)
  }

  tags(): CacheRepository {
    throw new Error('tags are not supported by FakeCache')
  }
}
