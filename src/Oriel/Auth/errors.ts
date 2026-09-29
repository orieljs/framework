import type { AuthenticationError as AuthenticationErrorContract, OrielError } from '@orieljs/contracts'

/** Laravel's AuthenticationException: 401 JSON, or a redirect to the login page. */
export class AuthenticationError extends Error implements AuthenticationErrorContract {
  readonly kind = 'Authentication' as const
  readonly status = 401
  override readonly name = 'AuthenticationError'

  constructor(
    message = 'Unauthenticated.',
    readonly guards: string[] = [],
    readonly redirectTo?: string,
  ) {
    super(message)
  }
}

/** Laravel's AuthorizationException: 403 by default, or the status a policy chose (denyWithStatus/denyAsNotFound). */
export class AuthorizationError extends Error implements OrielError {
  readonly kind = 'Authorization' as const
  override readonly name = 'AuthorizationError'
  readonly status: number
  readonly code: string | undefined

  constructor(message?: string, status = 403, code?: string) {
    super(message === undefined || message === '' ? 'This action is unauthorized.' : message)
    this.status = status
    this.code = code
  }
}
