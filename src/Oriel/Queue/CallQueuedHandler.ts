import {
  BatchRepository,
  BusDispatcher,
  CacheManager,
  ClassRegistry,
  QueueManager,
  type Container,
  type Job,
} from '@orieljs/contracts'
import { MissingModelError } from './errors'
import type { BaseJob } from './jobs/BaseJob'
import type { QueueBase } from './queues/QueueBase'
import { optionalString, restoreJob, type QueueJobPayload } from './payload'
import { QUEUE_JOB, type UniqueLockSpec } from './symbols'

type Next = (job: Job) => Promise<unknown>
/** Job middleware: a function or an object with handle(job, next), like Laravel's job middleware classes. */
export type JobMiddleware = ((job: Job, next: Next) => unknown) | { handle(job: Job, next: Next): unknown }

interface WithMiddleware {
  middleware?: (() => JobMiddleware[]) | JobMiddleware[]
}

/**
 * Laravel's CallQueuedHandler: restores the job from its payload and runs it through its middleware, then does the
 * chain / batch / unique-lock bookkeeping. failed() is the other half, called by BaseJob.fail().
 */
export class CallQueuedHandler {
  constructor(private readonly container: Container) {}

  async call(job: BaseJob): Promise<void> {
    const payload = job.payload()
    let instance: Job
    try {
      instance = await restoreJob(payload, this.container.make(ClassRegistry))
    } catch (error) {
      if (error instanceof MissingModelError) return this.handleModelNotFound(job, payload, error)
      throw error
    }
    ;(instance as unknown as Record<symbol, unknown>)[QUEUE_JOB] = job

    const untilProcessing = payload.uniqueLock?.untilProcessing === true
    if (untilProcessing) await this.releaseUniqueLock(payload)

    await this.dispatchThroughMiddleware(instance)

    // A job that failed itself (this.fail() in handle()) had its lock released by failed() already.
    if (!job.isReleased() && !job.hasFailed() && !untilProcessing) await this.releaseUniqueLock(payload)
    try {
      if (!job.hasFailed() && !job.isReleased()) {
        await this.dispatchNextJobInChain(payload)
        await this.recordSuccessfulBatchJob(payload)
      }
    } catch (error) {
      // This job succeeded; what threw is the next link or a batch callback (on the sync queue they run inline).
      // Delete the job first, so the caller's fail() doesn't record a success as a failure.
      if (!job.isDeletedOrReleased()) await job.delete()
      throw error
    }
    if (!job.isDeletedOrReleased()) await job.delete()
  }

  /** Called by BaseJob.fail() after the job was deleted. */
  async failed(job: BaseJob, error: unknown): Promise<void> {
    const payload = job.payload()
    let instance: Job | undefined
    try {
      instance = await restoreJob(payload, this.container.make(ClassRegistry))
    } catch {
      instance = undefined
    }
    if (payload.uniqueLock?.untilProcessing !== true) await this.releaseUniqueLock(payload)
    if (payload.batchId !== undefined && payload.batchCallback !== true && this.container.bound(BatchRepository)) {
      await this.container.make(BatchRepository).recordFailedJob(payload.batchId, payload.uuid, error)
    }
    // The chain's connection and queue, as its links get them; the connection the chain was running on otherwise.
    const chain = { connection: payload.chainConnection ?? job.getConnectionName(), queue: payload.chainQueue }
    for (const callback of payload.chainCatch ?? []) {
      await this.dispatchCallback(await restoreJob(callback, this.container.make(ClassRegistry)), chain)
    }
    if (instance && typeof instance.failed === 'function') await instance.failed(error)
  }

  /**
   * Dispatches a callback job (chain catch, batch then/catch/finally) through the Bus, or runs it inline. It goes to
   * `target`'s connection and queue (the chain's or the batch's) unless it names its own.
   */
  async dispatchCallback(callback: Job, target: { connection?: string; queue?: string } = {}): Promise<void> {
    if (!callback.connection && target.connection) callback.connection = target.connection
    if (!callback.queue && target.queue) callback.queue = target.queue
    if (this.container.bound(BusDispatcher)) await this.container.make(BusDispatcher).dispatch(callback)
    else await callback.handle()
  }

  private async handleModelNotFound(job: BaseJob, payload: QueueJobPayload, error: MissingModelError): Promise<void> {
    if (payload.deleteWhenMissingModels === true) return job.delete()
    return job.fail(error)
  }

  private async dispatchThroughMiddleware(instance: Job): Promise<void> {
    const declared = (instance as WithMiddleware).middleware
    const middleware = (typeof declared === 'function' ? declared.call(instance) : declared) ?? []
    const run = async (index: number, current: Job): Promise<unknown> => {
      const layer = middleware[index]
      if (layer === undefined) return current.handle()
      const next: Next = (passed) => run(index + 1, passed ?? current)
      return typeof layer === 'function' ? layer(current, next) : layer.handle(current, next)
    }
    await run(0, instance)
  }

  private async dispatchNextJobInChain(payload: QueueJobPayload): Promise<void> {
    const [next, ...rest] = payload.chain ?? []
    if (next === undefined) return
    const nextPayload: QueueJobPayload = { ...next, attempts: 0, pushedAt: Date.now() }
    if (rest.length > 0) nextPayload.chain = rest
    else delete nextPayload.chain
    if (payload.chainConnection !== undefined) nextPayload.chainConnection = payload.chainConnection
    if (payload.chainQueue !== undefined) nextPayload.chainQueue = payload.chainQueue
    if (payload.chainCatch !== undefined) nextPayload.chainCatch = payload.chainCatch

    // '' counts as unset, as it does in the Dispatcher.
    const connection = optionalString(next.data.connection) || payload.chainConnection || undefined
    const queue = optionalString(next.data.queue) || payload.chainQueue || undefined
    const delay = typeof next.data.delay === 'number' ? next.data.delay : undefined
    // A queue of Oriel's raises JobQueued for it; a driver from QueueManager.extend() is pushed to as before.
    const target = this.container.make(QueueManager).connection(connection) as ReturnType<QueueManager['connection']> & Partial<Pick<QueueBase, 'pushChained'>>
    if (typeof target.pushChained === 'function') await target.pushChained(nextPayload, queue, delay)
    else await target.pushRaw(nextPayload, queue, delay ?? 0)
  }

  private async recordSuccessfulBatchJob(payload: QueueJobPayload): Promise<void> {
    if (payload.batchId === undefined || payload.batchCallback === true || !this.container.bound(BatchRepository)) return
    await this.container.make(BatchRepository).recordSuccessfulJob(payload.batchId, payload.uuid)
  }

  private async releaseUniqueLock(payload: QueueJobPayload): Promise<void> {
    await releaseUniqueLock(this.container, payload.uniqueLock)
  }
}

/** Frees a unique job's lock (the one Bus took at dispatch), on its cache store. */
export async function releaseUniqueLock(container: Container, lock: UniqueLockSpec | undefined): Promise<void> {
  if (!lock || !container.bound(CacheManager)) return
  const cache = container.make(CacheManager)
  const store = lock.store !== undefined ? cache.store(lock.store) : cache
  await store.lock(lock.key).forceRelease()
}
