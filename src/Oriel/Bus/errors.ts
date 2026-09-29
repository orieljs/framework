import type { OrielError } from '@orieljs/contracts'

/** Base for bus errors: internal failures, reported and rendered as a 500 (kind 'Server'). */
export class BusError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name: string = 'BusError'
}

export class QueueUnavailableError extends BusError {
  override readonly name = 'QueueUnavailableError'
  constructor() {
    super('Queued jobs need the queue: register the QueueServiceProvider.')
  }
}

export class UniqueJobsNeedCacheError extends BusError {
  override readonly name = 'UniqueJobsNeedCacheError'
  constructor(job: string) {
    super(`[${job}] is a unique job, and unique jobs need a cache store for their lock. Register the CacheServiceProvider.`)
  }
}

export class BatchingUnavailableError extends BusError {
  override readonly name = 'BatchingUnavailableError'
  constructor() {
    super('Batches are stored in the database: register the QueueServiceProvider and the DatabaseServiceProvider.')
  }
}
