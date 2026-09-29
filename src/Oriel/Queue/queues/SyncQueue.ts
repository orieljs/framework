import type { QueueJob, QueuePayload } from '@orieljs/contracts'
import { SyncJob } from '../jobs/SyncJob'
import type { QueueJobPayload } from '../payload'
import { QueueBase } from './QueueBase'

/**
 * Runs jobs immediately, in the dispatching process (delays are ignored). The payload is still built and the job
 * restored from it, so sync behaves like a real worker. A failure is stored with the FailedJobProvider and rethrown.
 */
export class SyncQueue extends QueueBase {
  async pushRaw(payload: QueuePayload, queue?: string): Promise<string> {
    const job = new SyncJob(this.jobContext(), payload as QueueJobPayload, this.getQueue(queue))
    try {
      await job.fire()
    } catch (error) {
      if (!job.hasFailed()) await job.fail(error)
      throw error
    }
    return payload.uuid
  }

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
