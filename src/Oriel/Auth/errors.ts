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

/** The password given to logoutOtherDevices() isn't the user's. */
export class InvalidPasswordError extends Error {
  override readonly name = 'InvalidPasswordError'

  constructor() {
    super('The given password does not match the current password.')
  }
}

/** enableApp() on a user whose authenticator app already works: a new secret would silently stop it. */
export class TwoFactorAppAlreadyEnabledError extends Error {
  override readonly name = 'TwoFactorAppAlreadyEnabledError'

  constructor() {
    super("This user's authenticator app is set up already. Call TwoFactor.disableApp(user) first to set up another.")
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
