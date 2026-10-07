import { token } from './Container'

export interface Lock {
  /** Tries once. Returns whether it was acquired. */
  get(): Promise<boolean>
  /** Tries once. Runs the callback and releases if acquired, else returns false. */
  get<T>(callback: () => T | Promise<T>): Promise<T | false>
  /** Waits up to `seconds` to acquire. Throws LockTimeoutError (an OrielError, kind 'Server', status 500) on timeout. */
  block<T>(seconds: number, callback?: () => T | Promise<T>): Promise<T | true>
  release(): Promise<boolean>
  forceRelease(): Promise<void>
  owner(): string
}

export interface CacheRepository {
  get<T = unknown>(key: string): Promise<T | undefined>
  get<T>(key: string, defaultValue: T | (() => T)): Promise<T>
  many<T = unknown>(keys: string[]): Promise<Record<string, T | undefined>>
  has(key: string): Promise<boolean>
  missing(key: string): Promise<boolean>
  /** ttl in seconds; undefined = forever. */
  put(key: string, value: unknown, ttlSeconds?: number): Promise<boolean>
  /** Only stores if the key is missing. Atomic in every driver. */
  add(key: string, value: unknown, ttlSeconds?: number): Promise<boolean>
  increment(key: string, by?: number): Promise<number>
  decrement(key: string, by?: number): Promise<number>
  forever(key: string, value: unknown): Promise<boolean>
  pull<T = unknown>(key: string, defaultValue?: T): Promise<T | undefined>
  forget(key: string): Promise<boolean>
  flush(): Promise<boolean>
  remember<T>(key: string, ttlSeconds: number, callback: () => T | Promise<T>): Promise<T>
  rememberForever<T>(key: string, callback: () => T | Promise<T>): Promise<T>
  lock(name: string, seconds?: number, owner?: string): Lock
  /** Only supported by the redis store. Others throw. */
  tags(names: string | string[]): CacheRepository
}

export interface CacheManager extends CacheRepository {
  store(name?: string): CacheRepository
  extend(driver: string, factory: (config: Record<string, unknown>) => CacheRepository): void
}
export const CacheManager = token<CacheManager>('Cache.Manager')

/** Laravel's RateLimiter: hits per key, kept in the default cache store. */
export interface RateLimiter {
  tooManyAttempts(key: string, maxAttempts: number): Promise<boolean>
  /** Adds a hit; the window starts at the first hit and lasts `decaySeconds` (default 60). Returns the hit count. */
  hit(key: string, decaySeconds?: number): Promise<number>
  attempts(key: string): Promise<number>
  remaining(key: string, maxAttempts: number): Promise<number>
  /** Seconds until the key's window resets. */
  availableIn(key: string): Promise<number>
  clear(key: string): Promise<void>
}
export const RateLimiter = token<RateLimiter>('Cache.RateLimiter')
