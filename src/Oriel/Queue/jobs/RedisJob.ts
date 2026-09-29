import { decodePayload, type QueueJobPayload } from '../payload'
import type { RedisQueue } from '../queues/RedisQueue'
import { BaseJob, type JobContext } from './BaseJob'

/** A job popped from redis. `reserved` is the exact member stored in the `:reserved` set (attempts already bumped). */
export class RedisJob extends BaseJob {
  private readonly decoded: QueueJobPayload

  constructor(
    context: JobContext,
    private readonly redis: RedisQueue,
    private readonly job: string,
    private readonly reserved: string,
    queue: string,
  ) {
    super(context, queue)
    this.decoded = decodePayload(reserved)
  }

  getJobId(): string {
    return this.decoded.uuid
  }

  payload(): QueueJobPayload {
    return this.decoded
  }

  /** The payload as it was pushed (before the attempt was counted). */
  getRawBody(): string {
    return this.job
  }

  getReservedJob(): string {
    return this.reserved
  }

  override async delete(): Promise<void> {
    await super.delete()
    await this.redis.deleteReserved(this.queue, this)
  }

  override async release(delaySeconds = 0): Promise<void> {
    await super.release(delaySeconds)
    await this.redis.deleteAndRelease(this.queue, this, delaySeconds)
  }
}
