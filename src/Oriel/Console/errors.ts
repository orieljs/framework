import type { OrielError } from '@orieljs/contracts'

/**
 * CLI-only errors. Not `OrielError`: they never reach the HTTP exception handler (Contracts/Exceptions.ts's
 * ErrorKind union has no CLI member), and only ConsoleKernel.handle() ever catches them.
 */
export class InvalidSignatureError extends Error {
  override readonly name = 'InvalidSignatureError'
}

/** A question with no answer to take: secret() with -n/--no-interaction. The kernel prints it and exits 1. */
export class InputRequiredError extends Error {
  override readonly name = 'InputRequiredError'

  constructor(readonly question: string) {
    super(`The "${question}" question needs an answer, which --no-interaction can't give.`)
  }
}

export class CommandNotFoundError extends Error {
  constructor(
    message: string,
    readonly suggestions: string[] = [],
  ) {
    super(message)
  }
  override readonly name = 'CommandNotFoundError'
}

/**
 * Thrown by `withoutOverlapping()`/`onOneServer()` on a closure event (`call()`/`job()`) that has no `name()` yet —
 * Laravel's `CallbackEvent` throws the same message, since the mutex key for a closure event is `sha1(name())`
 * Unlike the two errors above, this one *can* be raised outside `ConsoleKernel.handle()`
 * (schedule building happens in `routes/console.ts`, not inside a running command), so it implements `OrielError`
 * with kind `'Server'`/status 500.
 */
export class ScheduleNameRequiredError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500 as const
  override readonly name = 'ScheduleNameRequiredError'
  constructor(method: 'withoutOverlapping' | 'onOneServer') {
    super(`A scheduled event name is required to prevent overlapping. Use the 'name' method before '${method}'.`)
  }
}
