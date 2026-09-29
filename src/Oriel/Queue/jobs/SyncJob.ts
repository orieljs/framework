import type { QueueJobPayload } from '../payload'
import { BaseJob, type JobContext } from './BaseJob'

/** The sync driver's job: runs once, in the dispatching process. release() only marks it (nothing to requeue). */
export class SyncJob extends BaseJob {
  constructor(
    context: JobContext,
    private readonly raw: QueueJobPayload,
    queue: string,
  ) {
    super(context, queue)
  }

  getJobId(): string {
    return this.raw.uuid
  }

  payload(): QueueJobPayload {
    return this.raw
  }

  override attempts(): number {
    return 1
  }
}
