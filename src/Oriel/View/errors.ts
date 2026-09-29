import type { ErrorKind, OrielError } from '@orieljs/contracts'

/**
 * Programmer errors (Laravel throws InvalidArgumentException for these). Not an HTTP condition, so kind 'Server':
 * the exception handler reports them and renders a 500 whose message is hidden unless app.debug is on.
 */
export class ViewRenderError extends Error implements OrielError {
  override readonly name: string = 'ViewRenderError'
  readonly kind: ErrorKind = 'Server'
  readonly status = 500
}

/** Laravel's "View [x] not found." (InvalidArgumentException). */
export class ViewNotFoundError extends Error implements OrielError {
  override readonly name: string = 'ViewNotFoundError'
  readonly kind: ErrorKind = 'Server'
  readonly status = 500
  constructor(readonly view: string, readonly searched: string[] = []) {
    super(`View [${view}] not found.`)
  }
}

/** A view file that doesn't default-export a component. */
export class InvalidViewError extends Error implements OrielError {
  override readonly name: string = 'InvalidViewError'
  readonly kind: ErrorKind = 'Server'
  readonly status = 500
}
