import type { OrielError } from '@orieljs/contracts'

/**
 * Thrown by check() when `verify` is on and the hash uses another algorithm (Laravel's RuntimeException).
 * A reported 500 ('Server' kind); the message is shown only with app.debug.
 */
export class HashAlgorithmError extends Error implements OrielError {
  override readonly name = 'HashAlgorithmError'
  readonly kind = 'Server' as const
  readonly status = 500
}
