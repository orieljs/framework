import { token } from './Container'
import type { HttpRequest } from './Http'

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
  /**
   * Laravel's touch(): the key's expiry set to `ttlSeconds` from now, its value left as it is. False (and nothing
   * stored) when the key is missing or expired; a ttl of 0 or less forgets the key.
   */
  touch(key: string, ttlSeconds: number): Promise<boolean>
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
  /** Takes back `amount` hits (default 1), as Laravel's decrement(). Returns the hit count. */
  decrement(key: string, decaySeconds?: number, amount?: number): Promise<number>
  remaining(key: string, maxAttempts: number): Promise<number>
  /** Seconds until the key's window resets. */
  availableIn(key: string): Promise<number>
  clear(key: string): Promise<void>
  /** Laravel's RateLimiter::for(): a named limiter, for `throttle:<name>`. */
  for(name: string, callback: RateLimiterCallback): void
  /** The named limiter's callback, or undefined. */
  limiter(name: string): RateLimiterCallback | undefined
  /**
   * Runs the callback unless `key` has had `maxAttempts` hits in its window, and counts the hit: the callback's result
   * (true when it returns nothing), or false without running it.
   */
  attempt<T>(key: string, maxAttempts: number, callback: () => T | Promise<T>, decaySeconds?: number): Promise<T | boolean>
}
export const RateLimiter = token<RateLimiter>('Cache.RateLimiter')

/** One limit a named limiter returns (Laravel's Limit): `maxAttempts` hits per `decaySeconds`, counted per `key`. */
export interface RateLimit {
  readonly key: string
  readonly maxAttempts: number
  readonly decaySeconds: number
  /** Limit.none(): never limits. */
  readonly unlimited?: boolean
}

/** What RateLimiter.for() takes: the limits for a request. */
export type RateLimiterCallback = (request: HttpRequest) => RateLimit | RateLimit[] | Promise<RateLimit | RateLimit[]>
