import type { OrielError, ValidationError } from '@orieljs/contracts'

export class ValidationErrorImpl extends Error implements ValidationError {
  readonly kind = 'Validation' as const
  readonly status = 422
  override readonly name = 'ValidationError'
  constructor(
    readonly errors: Record<string, string[]>,
    readonly errorBag = 'default',
    readonly redirectTo?: string,
  ) {
    super('The given data was invalid.')
  }
}

export class AuthorizationErrorImpl extends Error implements OrielError {
  readonly kind = 'Authorization' as const
  readonly status = 403
  override readonly name = 'AuthorizationError'
  constructor(message = 'This action is unauthorized.') {
    super(message)
  }
}

export class UnknownValidationRuleError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'UnknownValidationRuleError'
  constructor(name: string) {
    super(`Validation rule "${name}" is not registered. Register it with ValidationFactory.extend() first.`)
  }
}

/** A rule was written with a parameter it can't use (a bad regex, an unparseable date). A developer error, not a user one. */
export class InvalidRuleParameterError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'InvalidRuleParameterError'
  constructor(rule: string, parameter: string, reason: string) {
    super(`Validation rule "${rule}" has an invalid parameter "${parameter}": ${reason}`)
  }
}
