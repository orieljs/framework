import { __, RateLimiter, ValidationException } from '@orieljs/framework'

/**
 * `throttle:6,1` for a Live action, which takes no route middleware: `maxAttempts` tries a minute under `key`, each
 * counted before the action runs (a wrong current password counts too). Past them the action fails on `field` with
 * "Too many attempts. Please try again in N seconds.", which the form shows under that field.
 */
export async function throttle(key: string, field: string, maxAttempts = 6, decaySeconds = 60): Promise<void> {
  if (await RateLimiter.attempt(key, maxAttempts, () => true, decaySeconds)) return

  const seconds = await RateLimiter.availableIn(key)

  throw ValidationException.withMessages({ [field]: __('Too many attempts. Please try again in :seconds seconds.', { seconds }) })
}
