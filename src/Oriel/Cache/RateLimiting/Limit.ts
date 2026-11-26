import type { RateLimit } from '@orieljs/contracts'

/**
 * Laravel's Limit, what a named rate limiter returns: `maxAttempts` hits per `decaySeconds`, counted per `by()` key
 * (one count for everyone without it).
 *
 *     RateLimiter.for('uploads', (request) => Limit.perMinute(10).by(request.ip() ?? ''))
 */
export class Limit implements RateLimit {
  key = ''

  constructor(
    readonly maxAttempts: number,
    readonly decaySeconds: number,
    readonly unlimited = false,
  ) {}

  static perSecond(maxAttempts: number, decaySeconds = 1): Limit {
    return new Limit(maxAttempts, decaySeconds)
  }

  static perMinute(maxAttempts: number, decayMinutes = 1): Limit {
    return new Limit(maxAttempts, 60 * decayMinutes)
  }

  static perMinutes(decayMinutes: number, maxAttempts: number): Limit {
    return new Limit(maxAttempts, 60 * decayMinutes)
  }

  static perHour(maxAttempts: number, decayHours = 1): Limit {
    return new Limit(maxAttempts, 3600 * decayHours)
  }

  static perDay(maxAttempts: number, decayDays = 1): Limit {
    return new Limit(maxAttempts, 86400 * decayDays)
  }

  /** Laravel's Limit::none(): no limit, and no rate limit headers. */
  static none(): Limit {
    return new Limit(Number.MAX_SAFE_INTEGER, 60, true)
  }

  /** The key the hits are counted under, such as the user's id or the IP address. */
  by(key: unknown): this {
    this.key = String(key)
    return this
  }
}
