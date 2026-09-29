import type { Batch as BatchContract, BatchRepository } from '@orieljs/contracts'
import type { QueueJobPayload } from '../payload'

/** The `options` column: callbacks are stored as payloads. */
export interface StoredBatchOptions {
  allowFailures: boolean
  connection?: string
  queue?: string
  then: QueueJobPayload[]
  catch: QueueJobPayload[]
  finally: QueueJobPayload[]
}

export interface BatchAttributes {
  id: string
  name: string
  totalJobs: number
  pendingJobs: number
  failedJobs: number
  failedJobIds: string[]
  options: StoredBatchOptions
  createdAt: Date
  cancelledAt?: Date
  finishedAt?: Date
}

/** A snapshot of a batch row (Laravel's Illuminate\Bus\Batch). Call fresh() for current numbers. */
export class Batch implements BatchContract {
  readonly id: string
  readonly name: string
  readonly totalJobs: number
  readonly pendingJobs: number
  readonly failedJobs: number
  readonly failedJobIds: string[]
  readonly options: StoredBatchOptions
  readonly createdAt: Date
  readonly cancelledAt: Date | undefined
  readonly finishedAt: Date | undefined

  constructor(
    private readonly repository: BatchRepository,
    attributes: BatchAttributes,
  ) {
    this.id = attributes.id
    this.name = attributes.name
    this.totalJobs = attributes.totalJobs
    this.pendingJobs = attributes.pendingJobs
    this.failedJobs = attributes.failedJobs
    this.failedJobIds = attributes.failedJobIds
    this.options = attributes.options
    this.createdAt = attributes.createdAt
    this.cancelledAt = attributes.cancelledAt
    this.finishedAt = attributes.finishedAt
  }

  processedJobs(): number {
    return this.totalJobs - this.pendingJobs
  }

  /** Percentage of processed jobs, 0–100. */
  progress(): number {
    return this.totalJobs > 0 ? Math.round((this.processedJobs() / this.totalJobs) * 100) : 0
  }

  finished(): boolean {
    return this.finishedAt !== undefined
  }

  cancelled(): boolean {
    return this.cancelledAt !== undefined
  }

  hasFailures(): boolean {
    return this.failedJobs > 0
  }

  allowsFailures(): boolean {
    return this.options.allowFailures
  }

  cancel(): Promise<void> {
    return this.repository.cancel(this.id)
  }

  delete(): Promise<void> {
    return this.repository.delete(this.id)
  }

  fresh(): Promise<BatchContract | undefined> {
    return this.repository.find(this.id)
  }

  toJSON(): Record<string, unknown> {
    return {
      id: this.id,
      name: this.name,
      totalJobs: this.totalJobs,
      pendingJobs: this.pendingJobs,
      processedJobs: this.processedJobs(),
      progress: this.progress(),
      failedJobs: this.failedJobs,
      createdAt: this.createdAt,
      cancelledAt: this.cancelledAt,
      finishedAt: this.finishedAt,
    }
  }
}
