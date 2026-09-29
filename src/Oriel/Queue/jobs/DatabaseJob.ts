import { decodePayload, type QueueJobPayload } from '../payload'
import type { DatabaseQueue } from '../queues/DatabaseQueue'
import { BaseJob, type JobContext } from './BaseJob'

/** A row of the `jobs` table (Laravel 11 schema). Times are Unix seconds. */
export interface DatabaseJobRecord {
  id: number | string
  queue: string
  payload: string
  attempts: number
  reserved_at: number | null
  available_at: number
  created_at: number
}

/** A reserved row. attempts() comes from the row, not the payload. */
export class DatabaseJob extends BaseJob {
  private readonly decoded: QueueJobPayload

  constructor(
    context: JobContext,
    private readonly database: DatabaseQueue,
    private readonly record: DatabaseJobRecord,
    queue: string,
  ) {
    super(context, queue)
    this.decoded = { ...decodePayload(record.payload), attempts: Number(record.attempts) }
  }

  getJobId(): string {
    return String(this.record.id)
  }

  payload(): QueueJobPayload {
    return this.decoded
  }

  override attempts(): number {
    return Number(this.record.attempts)
  }

  getJobRecord(): DatabaseJobRecord {
    return this.record
  }

  /** Deletes the reserved row and inserts a fresh one, keeping the attempt count (Laravel's deleteAndRelease). */
  override async release(delaySeconds = 0): Promise<void> {
    await super.release(delaySeconds)
    await this.database.deleteAndRelease(this.queue, this, delaySeconds)
  }

  override async delete(): Promise<void> {
    await super.delete()
    await this.database.deleteReserved(this.getJobId())
  }
}
