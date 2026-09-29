import {
  BatchRepository,
  CacheManager,
  QueueManager,
  type Batch,
  type BusDispatcher,
  type Container,
  type Job,
} from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { QueueUnavailableError, UniqueJobsNeedCacheError } from './errors'
import { PendingBatch } from './PendingBatch'
import { PendingChain } from './PendingChain'
import { isQueueable, isUnique, optionalString, setSymbol, UNIQUE_LOCK } from './symbols'
import { UniqueLock } from './UniqueLock'

/** Seconds from a delay given as seconds or a Date. */
export function delaySeconds(delay: unknown): number {
  if (delay instanceof Date) return Math.max(0, (delay.getTime() - Date.now()) / 1000)
  return typeof delay === 'number' && delay > 0 ? delay : 0
}

/** Laravel's Illuminate\Bus\Dispatcher. */
export class Dispatcher implements BusDispatcher {
  /** Jobs deferred with dispatchAfterResponse(), per container: each request scope has its own list. */
  readonly #afterResponse = new WeakMap<object, Job[]>()

  constructor(private readonly container: Container) {}

  /** Queues the job when it is queueable, otherwise runs it now and returns handle()'s result. */
  async dispatch(job: Job): Promise<unknown> {
    return isQueueable(job) ? this.dispatchToQueue(job) : this.dispatchNow(job)
  }

  /** Runs the job now. A queueable job still goes through the sync queue (payload, middleware, failed_jobs). */
  async dispatchSync(job: Job): Promise<unknown> {
    return isQueueable(job) ? this.dispatchToQueue(job, 'sync') : this.dispatchNow(job)
  }

  /** Calls handle() directly: no serialization, no queue middleware. */
  async dispatchNow(job: Job): Promise<unknown> {
    return job.handle()
  }

  /**
   * Pushes the job on its connection and queue (with its delay). A unique job whose lock is taken is dropped and
   * undefined is returned. Returns the queue's job id otherwise.
   */
  async dispatchToQueue(job: Job, connection?: string): Promise<unknown> {
    if (!this.container.bound(QueueManager)) throw new QueueUnavailableError()
    const lock = isUnique(job) ? await this.acquireUniqueLock(job) : undefined
    if (lock === false) return undefined
    try {
      // Inside the try: an unknown connection (or a driver that fails to build) must release the lock too.
      const queue = this.container.make(QueueManager).connection(connection ?? (optionalString(job.connection) || undefined))
      const queueName = optionalString(job.queue) || undefined
      const delay = delaySeconds(job.delay)
      return delay > 0 ? await queue.later(delay, job, queueName) : await queue.push(job, queueName)
    } catch (error) {
      if (lock) await new UniqueLock(this.container.make(CacheManager)).release(lock)
      throw error
    }
  }

  #afterResponseList(): Job[] {
    const owner = currentContainer() ?? this.container
    let list = this.#afterResponse.get(owner)
    if (list === undefined) this.#afterResponse.set(owner, (list = []))
    return list
  }

  /** Runs the job (like dispatchSync) after the response is sent, or after the current queued job. */
  dispatchAfterResponse(job: Job): void {
    this.#afterResponseList().push(job)
  }

  /** Runs the jobs deferred by dispatchAfterResponse() (the provider's terminating callback and the worker call it). */
  async flushAfterResponse(): Promise<void> {
    for (const job of this.#afterResponseList().splice(0)) await this.dispatchSync(job)
  }

  chain(jobs: Job[]): PendingChain {
    return new PendingChain(this, jobs)
  }

  batch(jobs: Job[]): PendingBatch {
    return new PendingBatch(this.container, jobs)
  }

  async findBatch(id: string): Promise<Batch | undefined> {
    if (!this.container.bound(BatchRepository)) return undefined
    return this.container.make(BatchRepository).find(id)
  }

  /** The lock spec, or false when another dispatch holds the lock. */
  private async acquireUniqueLock(job: Job) {
    if (!this.container.bound(CacheManager)) throw new UniqueJobsNeedCacheError(job.constructor.name)
    const spec = await new UniqueLock(this.container.make(CacheManager)).acquire(job)
    if (!spec) return false as const
    setSymbol(job, UNIQUE_LOCK, spec)
    return spec
  }
}
