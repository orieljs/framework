import type { CacheManager, RateLimiter as RateLimiterContract } from '@orieljs/contracts'
import { CacheManager as CacheManagerToken, RateLimiter as RateLimiterToken } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { facade } from '@orieljs/support'

export const Cache = facade<CacheManager>(CacheManagerToken)

/** The RateLimiter facade: RateLimiter.tooManyAttempts(key, 5), RateLimiter.hit(key), RateLimiter.clear(key). */
export const RateLimiter = facade<RateLimiterContract>(RateLimiterToken)

export function cache(): CacheManager
export function cache(key: string): Promise<unknown>
export function cache(values: Record<string, unknown>, ttlSeconds?: number): Promise<boolean>
export function cache(arg?: string | Record<string, unknown>, ttlSeconds?: number): unknown {
  const manager = inject(CacheManagerToken)
  if (arg === undefined) return manager
  if (typeof arg === 'string') return manager.get(arg)
  return Promise.all(Object.entries(arg).map(([key, value]) => manager.put(key, value, ttlSeconds))).then((results) =>
    results.every(Boolean),
  )
}
