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

/**
 * Laravel's ValidationException, for failing a request by hand:
 * `throw ValidationException.withMessages({ email: __('auth.failed') })`. Rendered like any validation error: 422 JSON,
 * or a redirect back with the errors.
 */
export class ValidationException extends ValidationErrorImpl {
  /** Messages per field, each a string or a list. */
  static withMessages(messages: Record<string, string | readonly string[]>): ValidationException {
    const errors = Object.fromEntries(Object.entries(messages).map(([field, list]) => [field, typeof list === 'string' ? [list] : [...list]]))
    return new ValidationException(errors)
  }

  constructor(errors: Record<string, string[]>, errorBag = 'default', redirectTo?: string) {
    super(errors, errorBag, redirectTo)
    this.message = summarize(errors)
  }
}

/** "The first message. (and 2 more errors)" (Laravel's ValidationException::summarize()). */
function summarize(errors: Record<string, string[]>): string {
  const messages = Object.values(errors).flat()
  if (messages.length === 0) return 'The given data was invalid.'
  const more = messages.length - 1
  return more === 0 ? messages[0]! : `${messages[0]!} (and ${more} more ${more === 1 ? 'error' : 'errors'})`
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
