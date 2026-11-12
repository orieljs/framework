import { randomUUID } from 'node:crypto'
import {
  ClassRegistry,
  type BatchRepository,
  type Container,
  type DatabaseConnection,
  type Job,
  type PendingBatchOptions,
} from '@orieljs/contracts'
import { CallQueuedHandler } from '../CallQueuedHandler'
import { createPayload, restoreJob, type QueueJobPayload } from '../payload'
import { ensureAppClasses } from '../console/discoverJobs'
import { BATCH_CALLBACK, setSymbolValue } from '../symbols'
import { Batch, type StoredBatchOptions } from './Batch'

/** A row of `job_batches` (Laravel 11 schema). Times are Unix seconds. */
interface BatchRow {
  id: string
  name: string
  total_jobs: number
  pending_jobs: number
  failed_jobs: number
  failed_job_ids: string
  options: string | null
  created_at: number
  cancelled_at: number | null
  finished_at: number | null
}

interface Counts {
  pendingJobs: number
  failedJobs: number
}

const toDate = (seconds: number | null): Date | undefined => (seconds === null || seconds === undefined ? undefined : new Date(Number(seconds) * 1000))

/** Laravel's DatabaseBatchRepository plus Batch::recordSuccessfulJob/recordFailedJob. */
export class DatabaseBatchRepository implements BatchRepository {
  private readonly handler: CallQueuedHandler

  constructor(
    private readonly container: Container,
    private readonly database: () => DatabaseConnection,
    private readonly table = 'job_batches',
  ) {
    this.handler = new CallQueuedHandler(container)
  }

  async store(options: PendingBatchOptions): Promise<Batch> {
    const id = randomUUID()
    await ensureAppClasses(this.container)
    const registry = this.container.make(ClassRegistry)
    const payloads = (jobs: Job[]): QueueJobPayload[] => jobs.map((job) => createPayload(job, registry))
    const stored: StoredBatchOptions = {
      allowFailures: options.allowFailures,
      then: payloads(options.then),
      catch: payloads(options.catch),
      finally: payloads(options.finally),
    }
    if (options.connection !== undefined) stored.connection = options.connection
    if (options.queue !== undefined) stored.queue = options.queue
    await this.database().table(this.table).insert({
      id,
      name: options.name,
      total_jobs: 0,
      pending_jobs: 0,
      failed_jobs: 0,
      failed_job_ids: '[]',
      options: JSON.stringify(stored),
      created_at: this.now(),
      cancelled_at: null,
      finished_at: null,
    })
    return (await this.find(id))!
  }

  async find(id: string): Promise<Batch | undefined> {
    const row = await this.database().table<BatchRow>(this.table).where('id', id).first()
    return row ? this.toBatch(row) : undefined
  }

  async incrementTotalJobs(id: string, amount: number): Promise<void> {
    await this.database().transaction(async (db) => {
      await db.table(this.table).where('id', id).increment('total_jobs', amount, { finished_at: null })
      await db.table(this.table).where('id', id).increment('pending_jobs', amount)
    })
  }

  async recordSuccessfulJob(id: string, jobUuid: string): Promise<void> {
    const counts = await this.updateAtomicValues(id, (row, failedIds) => ({
      pending_jobs: Number(row.pending_jobs) - 1,
      failed_jobs: Number(row.failed_jobs),
      failed_job_ids: failedIds.filter((failed) => failed !== jobUuid),
    }))
    if (!counts) return
    if (counts.pendingJobs === 0) await this.markAsFinished(id)
    const batch = await this.find(id)
    if (!batch) return
    if (counts.pendingJobs === 0) await this.invoke(batch, batch.options.then)
    if (counts.pendingJobs - counts.failedJobs === 0) await this.invoke(batch, batch.options.finally)
  }

  async recordFailedJob(id: string, jobUuid: string, _error: unknown): Promise<void> {
    const counts = await this.updateAtomicValues(id, (row, failedIds) => ({
      pending_jobs: Number(row.pending_jobs),
      failed_jobs: Number(row.failed_jobs) + 1,
      failed_job_ids: [...new Set([...failedIds, jobUuid])],
    }))
    if (!counts) return
    const before = await this.find(id)
    if (!before) return
    if (counts.failedJobs === 1 && !before.allowsFailures()) await this.cancel(id)
    const batch = (await this.find(id))!
    if (counts.failedJobs === 1) await this.invoke(batch, batch.options.catch)
    if (counts.pendingJobs - counts.failedJobs === 0) await this.invoke(batch, batch.options.finally)
  }

  async markAsFinished(id: string): Promise<void> {
    await this.database().table(this.table).where('id', id).update({ finished_at: this.now() })
  }

  async cancel(id: string): Promise<void> {
    const now = this.now()
    await this.database().table(this.table).where('id', id).update({ cancelled_at: now, finished_at: now })
  }

  async delete(id: string): Promise<void> {
    await this.database().table(this.table).where('id', id).delete()
  }

  /** Read-modify-write of the counters under a row lock (Laravel's updateAtomicValues). */
  private async updateAtomicValues(
    id: string,
    change: (row: BatchRow, failedIds: string[]) => { pending_jobs: number; failed_jobs: number; failed_job_ids: string[] },
  ): Promise<Counts | undefined> {
    return this.database().transaction(async (db) => {
      const row = await db.table<BatchRow>(this.table).where('id', id).lockForUpdate().first()
      if (!row) return undefined
      const values = change(row, JSON.parse(row.failed_job_ids || '[]') as string[])
      await db.table(this.table).where('id', id).update({ ...values, failed_job_ids: JSON.stringify(values.failed_job_ids) })
      return { pendingJobs: values.pending_jobs, failedJobs: values.failed_jobs }
    })
  }

  /** Restores each callback job, gives it the batch id, marks it as a callback (so it isn't counted) and dispatches it. */
  private async invoke(batch: Batch, callbacks: QueueJobPayload[]): Promise<void> {
    const registry = this.container.make(ClassRegistry)
    for (const payload of callbacks) {
      const job = await restoreJob(payload, registry)
      ;(job as { batchId?: string }).batchId = batch.id
      setSymbolValue(job, BATCH_CALLBACK, true)
      await this.handler.dispatchCallback(job, { connection: batch.options.connection, queue: batch.options.queue })
    }
  }

  private toBatch(row: BatchRow): Batch {
    const options = (row.options ? JSON.parse(row.options) : {}) as Partial<StoredBatchOptions>
    return new Batch(this, {
      id: row.id,
      name: row.name,
      totalJobs: Number(row.total_jobs),
      pendingJobs: Number(row.pending_jobs),
      failedJobs: Number(row.failed_jobs),
      failedJobIds: JSON.parse(row.failed_job_ids || '[]') as string[],
      options: { allowFailures: false, then: [], catch: [], finally: [], ...options },
      createdAt: toDate(row.created_at)!,
      cancelledAt: toDate(row.cancelled_at),
      finishedAt: toDate(row.finished_at),
    })
  }

  private now(): number {
    return Math.floor(Date.now() / 1000)
  }
}
