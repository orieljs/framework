import { RateLimiter, ThrottleRequestsError } from '@orieljs/framework'

/**
 * `throttle:6,1` for a Live action, which takes no route middleware: `maxAttempts` tries a minute under `key`, each
 * counted before the action runs (a wrong current password counts too). Past them the action throws
 * ThrottleRequestsError, the 429 the route middleware answers.
 */
export async function throttle(key: string, maxAttempts = 6, decaySeconds = 60): Promise<void> {
  if (await RateLimiter.attempt(key, maxAttempts, () => true, decaySeconds)) return

  const retryAfter = await RateLimiter.availableIn(key)

  throw new ThrottleRequestsError({ 'Retry-After': String(retryAfter), 'X-RateLimit-Limit': String(maxAttempts), 'X-RateLimit-Remaining': '0' })
}
