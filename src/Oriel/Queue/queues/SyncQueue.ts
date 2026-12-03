import type { Job, QueueJob, QueuePayload } from '@orieljs/contracts'
import { dispatchQueueEvent, JobProcessed, JobProcessing } from '../events'
import { SyncJob } from '../jobs/SyncJob'
import type { QueueJobPayload } from '../payload'
import { QueueBase } from './QueueBase'

/**
 * Runs jobs immediately, in the dispatching process (delays are ignored). The payload is still built and the job
 * restored from it, so sync behaves like a real worker. A failure is stored with the FailedJobProvider and rethrown.
 * As Laravel 11's, it dispatches JobProcessing, JobProcessed and JobFailed, and no JobQueued.
 */
export class SyncQueue extends QueueBase {
  async pushRaw(payload: QueuePayload, queue?: string): Promise<string> {
    const job = new SyncJob(this.jobContext(), payload as QueueJobPayload, this.getQueue(queue))
    try {
      await dispatchQueueEvent(this.container, new JobProcessing(this.connectionName, job))
      await job.fire()
      await dispatchQueueEvent(this.container, new JobProcessed(this.connectionName, job))
    } catch (error) {
      if (!job.hasFailed()) await job.fail(error)
      throw error
    }
    return payload.uuid
  }

  /** A chain's next job runs at once, as any sync job: nothing is queued, so no JobQueued. */
  override pushChained(payload: QueueJobPayload, queue?: string): Promise<string> {
    return this.pushRaw(payload, queue)
  }

  /** The job has run already: nothing was queued. */
  protected override async raiseJobQueued(_queue: string, _id: string, _job: Job, _payload: QueuePayload, _delay: number | undefined): Promise<void> {}

  async pop(): Promise<QueueJob | undefined> {
    return undefined
  }

  async size(): Promise<number> {
    return 0
  }

  async clear(): Promise<number> {
    return 0
  }
}
