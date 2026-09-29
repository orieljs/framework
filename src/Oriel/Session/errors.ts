import type { OrielError } from '@orieljs/contracts'

/** Laravel's TokenMismatchException: rendered as 419 by the exception handler. */
export class TokenMismatchError extends Error implements OrielError {
  readonly kind = 'TokenMismatch' as const
  readonly status = 419
  override readonly name = 'TokenMismatchError'
  constructor(message = 'CSRF token mismatch.') {
    super(message)
  }
}
