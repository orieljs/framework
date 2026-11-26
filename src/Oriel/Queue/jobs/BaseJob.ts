import { FailedJobProvider, type Container, type QueueJob } from '@orieljs/contracts'
import type { CallQueuedHandler } from '../CallQueuedHandler'
import { ManuallyFailedError } from '../errors'
import { dispatchQueueEvent, JobFailed } from '../events'
import type { QueueJobPayload } from '../payload'

/** What every queue job needs from its driver. */
export interface JobContext {
  /** The container the driver was built with (the application). Used for FailedJobProvider and the handler. */
  container: Container
  handler: CallQueuedHandler
  connectionName: string
}

/** Laravel's Illuminate\Queue\Jobs\Job: state flags, fire(), fail(), and payload accessors. */
export abstract class BaseJob implements QueueJob {
  protected deleted = false
  protected released = false
  protected failedFlag = false

  constructor(
    protected readonly context: JobContext,
    protected readonly queue: string,
  ) {}

  abstract getJobId(): string
  abstract payload(): QueueJobPayload

  attempts(): number {
    return this.payload().attempts
  }

  getQueue(): string {
    return this.queue
  }

  getConnectionName(): string {
    return this.context.connectionName
  }

  uuid(): string {
    return this.payload().uuid
  }

  /** The job's display name (its class name unless it defines displayName()). */
  resolveName(): string {
    return this.payload().displayName
  }

  maxTries(): number | undefined {
    return this.payload().maxTries
  }

  backoff(): number[] | undefined {
    return this.payload().backoff
  }

  timeout(): number | undefined {
    return this.payload().timeout
  }

  retryUntil(): number | undefined {
    return this.payload().retryUntil
  }

  shouldFailOnTimeout(): boolean {
    return this.payload().failOnTimeout === true
  }

  async delete(): Promise<void> {
    this.deleted = true
  }

  async release(_delaySeconds = 0): Promise<void> {
    this.released = true
  }

  isDeleted(): boolean {
    return this.deleted
  }

  isReleased(): boolean {
    return this.released
  }

  isDeletedOrReleased(): boolean {
    return this.deleted || this.released
  }

  hasFailed(): boolean {
    return this.failedFlag
  }

  markAsFailed(): void {
    this.failedFlag = true
  }

  /** Runs the job through CallQueuedHandler. */
  async fire(): Promise<void> {
    await this.context.handler.call(this)
  }

  /**
   * Marks the job as failed, deletes it, runs the handler's failure bookkeeping (unique lock, batch, chain catch,
   * the job's failed() hook), stores it with the FailedJobProvider and dispatches JobFailed. A job that was already
   * deleted is ignored.
   */
  async fail(error?: unknown): Promise<void> {
    this.markAsFailed()
    if (this.deleted) return
    const reason = error ?? new ManuallyFailedError()
    try {
      await this.delete()
      await this.context.handler.failed(this, reason)
    } finally {
      const { container } = this.context
      try {
        if (container.bound(FailedJobProvider)) {
          await container.make(FailedJobProvider).log(this.getConnectionName(), this.getQueue(), this.payload(), reason)
        }
      } finally {
        await dispatchQueueEvent(container, new JobFailed(this.getConnectionName(), this, reason))
      }
    }
  }
}
