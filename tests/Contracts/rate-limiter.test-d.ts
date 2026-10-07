import { RateLimiter, type RateLimiter as RateLimiterContract, type Token } from '@orieljs/contracts'
import { expectTypeOf, test } from 'vitest'

test('RateLimiter counts hits per key in the cache', () => {
  expectTypeOf(RateLimiter).toEqualTypeOf<Token<RateLimiterContract>>()
  expectTypeOf<RateLimiterContract['tooManyAttempts']>().toEqualTypeOf<(key: string, maxAttempts: number) => Promise<boolean>>()
  expectTypeOf<RateLimiterContract['hit']>().toEqualTypeOf<(key: string, decaySeconds?: number) => Promise<number>>()
  expectTypeOf<RateLimiterContract['attempts']>().toEqualTypeOf<(key: string) => Promise<number>>()
  expectTypeOf<RateLimiterContract['remaining']>().toEqualTypeOf<(key: string, maxAttempts: number) => Promise<number>>()
  expectTypeOf<RateLimiterContract['availableIn']>().toEqualTypeOf<(key: string) => Promise<number>>()
  expectTypeOf<RateLimiterContract['clear']>().toEqualTypeOf<(key: string) => Promise<void>>()
})
