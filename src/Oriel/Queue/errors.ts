import type { ModelNotFoundError, OrielError } from '@orieljs/contracts'

/** Base for queue errors: internal failures, reported and rendered as a 500 (kind 'Server'). */
export class QueueError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name: string = 'QueueError'
}

/** A job (or a value inside it) can't be turned into a payload. Thrown at dispatch time. */
export class JobSerializationError extends QueueError {
  override readonly name = 'JobSerializationError'
}

export class JobClassNotFoundError extends QueueError {
  override readonly name = 'JobClassNotFoundError'
  constructor(readonly className: string) {
    super(
      `Job class [${className}] is not registered in the ClassRegistry. Register it in a service provider ` +
        `(app.make(ClassRegistry).register(${className})), or put it in app/Jobs so queue:work discovers it.`,
    )
  }
}

/** A model stored in a payload no longer exists. Implements the ModelNotFoundError contract. */
export class MissingModelError extends Error implements ModelNotFoundError {
  readonly kind = 'ModelNotFound' as const
  readonly status = 404
  override readonly name = 'MissingModelError'
  constructor(
    readonly model: string,
    readonly ids: unknown[],
  ) {
    super(`No query results for model [${model}] ${ids.join(', ')}`)
  }
}

export class MaxAttemptsExceededError extends QueueError {
  override readonly name = 'MaxAttemptsExceededError'
  constructor(readonly job: string) {
    super(`${job} has been attempted too many times.`)
  }
}

export class TimeoutExceededError extends QueueError {
  override readonly name = 'TimeoutExceededError'
  constructor(readonly job: string) {
    super(`${job} has timed out.`)
  }
}

/** Used when fail() is called without an error. */
export class ManuallyFailedError extends QueueError {
  override readonly name = 'ManuallyFailedError'
  constructor() {
    super('The job was manually marked as failed.')
  }
}

export class UnknownQueueConnectionError extends QueueError {
  override readonly name = 'UnknownQueueConnectionError'
  constructor(readonly connection: string) {
    super(`The [${connection}] queue connection has not been configured.`)
  }
}

export class UnknownQueueDriverError extends QueueError {
  override readonly name = 'UnknownQueueDriverError'
  constructor(readonly driver: string) {
    super(`No connector for [${driver}].`)
  }
}
