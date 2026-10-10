import { BusDispatcher, type Batch, type Job, type QueueJob, type ShouldQueue } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { PendingDispatch } from './PendingDispatch'
import { getSymbol, QUEUE_JOB, SHOULD_QUEUE } from './symbols'

type Condition = boolean | (() => boolean)
const holds = (condition: Condition): boolean => (typeof condition === 'function' ? condition() : condition)

/**
 * Laravel's Dispatchable + InteractsWithQueue + Batchable for a job class. Extending it gives `Job.dispatch(...)`
 * statics and `this.release()` / `this.attempts()` / `this.fail()` / `this.batch()` inside handle(). A Dispatchable
 * job is NOT queued by itself (like a Laravel job without ShouldQueue); extend Queueable for that.
 */
export abstract class Dispatchable implements Job {
  // No option fields are declared here on purpose: subclasses write `tries = 3` without `override`, and nothing is
  // serialized (or counts as a queue option) unless the job sets it.
  abstract handle(): unknown

  /** `ProcessPodcast.dispatch(podcast)`: dispatched on the next microtask, or when awaited. */
  static dispatch<A extends unknown[]>(this: new (...args: A) => Job, ...args: A): PendingDispatch {
    return new PendingDispatch(new this(...args))
  }

  static dispatchIf<A extends unknown[]>(this: new (...args: A) => Job, condition: Condition, ...args: A): PendingDispatch {
    return new PendingDispatch(holds(condition) ? new this(...args) : undefined)
  }

  static dispatchUnless<A extends unknown[]>(this: new (...args: A) => Job, condition: Condition, ...args: A): PendingDispatch {
    return new PendingDispatch(holds(condition) ? undefined : new this(...args))
  }

  /** Runs now (a queueable job goes through the sync queue). Returns handle()'s result for plain jobs. */
  static dispatchSync<A extends unknown[]>(this: new (...args: A) => Job, ...args: A): Promise<unknown> {
    return inject(BusDispatcher).dispatchSync(new this(...args))
  }

  static dispatchAfterResponse<A extends unknown[]>(this: new (...args: A) => Job, ...args: A): void {
    inject(BusDispatcher).dispatchAfterResponse(new this(...args))
  }

  onConnection(connection: string): this {
    ;(this as Job).connection = connection
    return this
  }

  onQueue(queue: string): this {
    ;(this as Job).queue = queue
    return this
  }

  /** The queue job running this instance (undefined when it runs outside a queue). */
  queueJob(): QueueJob | undefined {
    return getSymbol<QueueJob>(this, QUEUE_JOB)
  }

  /** How many times the job has been attempted (1 outside a queue). */
  attempts(): number {
    return this.queueJob()?.attempts() ?? 1
  }

  /** Puts the job back on the queue, available again after `delaySeconds`. */
  async release(delaySeconds = 0): Promise<void> {
    await this.queueJob()?.release(delaySeconds)
  }

  async delete(): Promise<void> {
    await this.queueJob()?.delete()
  }

  /** Marks the job as failed now (no more retries): failed_jobs, failed(), batch and chain bookkeeping. */
  async fail(error?: unknown): Promise<void> {
    await this.queueJob()?.fail(error)
  }

  /** The batch this job belongs to. */
  async batch(): Promise<Batch | undefined> {
    const batchId = (this as { batchId?: unknown }).batchId
    return typeof batchId === 'string' ? inject(BusDispatcher).findBatch(batchId) : undefined
  }
}

/**
 * A queued job: Laravel's `implements ShouldQueue` + `use Queueable`. `dispatch()` pushes it onto the queue.
 * The marker lives on the prototype, so it is never serialized.
 */
export abstract class Queueable extends Dispatchable implements ShouldQueue {
  /** ShouldQueue's marker, so subclasses may write `implements ShouldQueue` without the field. */
  get shouldQueue(): true {
    return true
  }
}
Object.defineProperty(Queueable.prototype, SHOULD_QUEUE, { value: true })
