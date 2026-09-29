import type { Container, DatabaseConnection, QueueJob, QueuePayload } from '@orieljs/contracts'
import { DatabaseJob, type DatabaseJobRecord } from '../jobs/DatabaseJob'
import { encodePayload } from '../payload'
import { QueueBase } from './QueueBase'

export interface DatabaseQueueOptions {
  table?: string
  queue?: string
  /** Seconds before a reserved job is considered lost and handed out again (Laravel's retry_after, default 90). */
  retryAfter?: number
}

/** How many times pop() retries when another worker reserved the row it found first. */
const RESERVE_ATTEMPTS = 3

/**
 * Laravel's DatabaseQueue on the `jobs` table. Reservation is a `SELECT … FOR UPDATE` plus a conditional UPDATE on
 * the row's attempts and reserved_at, so a row can never be reserved twice, even on SQLite.
 */
export class DatabaseQueue extends QueueBase {
  private readonly table: string
  private readonly retryAfter: number

  constructor(
    container: Container,
    private readonly database: () => DatabaseConnection,
    options: DatabaseQueueOptions = {},
  ) {
    super(container, options.queue ?? 'default')
    this.table = options.table ?? 'jobs'
    this.retryAfter = options.retryAfter ?? 90
  }

  async pushRaw(payload: QueuePayload, queue?: string, delaySeconds = 0): Promise<string> {
    return this.pushToDatabase(this.getQueue(queue), payload, delaySeconds, 0)
  }

  async pop(queue?: string): Promise<QueueJob | undefined> {
    const name = this.getQueue(queue)
    let attempt = 0
    while (attempt < RESERVE_ATTEMPTS) {
      const outcome = await this.database().transaction(async (db) => {
        const record = await this.getNextAvailableJob(db, name)
        if (!record) return 'empty' as const
        return (await this.markJobAsReserved(db, record)) ? record : ('taken' as const)
      })
      if (outcome === 'empty') return undefined
      if (outcome === 'taken') {
        attempt++
        continue
      }
      try {
        return new DatabaseJob(this.jobContext(), this, outcome, name)
      } catch (error) {
        // A corrupt row isn't a lost reservation race: record it, remove it, and look at the next row.
        await this.failCorrupt(name, outcome.payload, error)
        await this.deleteReserved(String(outcome.id))
      }
    }
    return undefined
  }

  async size(queue?: string): Promise<number> {
    return this.database().table(this.table).where('queue', this.getQueue(queue)).count()
  }

  async clear(queue?: string): Promise<number> {
    return this.database().table(this.table).where('queue', this.getQueue(queue)).delete()
  }

  async deleteReserved(id: string): Promise<void> {
    await this.database().table(this.table).where('id', this.key(id)).delete()
  }

  async deleteAndRelease(queue: string, job: DatabaseJob, delaySeconds: number): Promise<void> {
    await this.database().transaction(async (db) => {
      await db.table(this.table).where('id', this.key(job.getJobId())).delete()
      await this.pushToDatabase(queue, job.payload(), delaySeconds, job.attempts(), db)
    })
  }

  private async pushToDatabase(queue: string, payload: QueuePayload, delaySeconds: number, attempts: number, db = this.database()): Promise<string> {
    const now = this.currentTime()
    const id = await db.table(this.table).insertGetId({
      queue,
      payload: encodePayload({ ...payload, attempts: 0 }),
      attempts,
      reserved_at: null,
      available_at: now + Math.max(0, Math.round(delaySeconds)),
      created_at: now,
    })
    return String(id)
  }

  /** The oldest available row, or the oldest reservation older than retry_after, whichever has the lower id. */
  private async getNextAvailableJob(db: DatabaseConnection, queue: string): Promise<DatabaseJobRecord | undefined> {
    const now = this.currentTime()
    const available = await db
      .table<DatabaseJobRecord>(this.table)
      .where('queue', queue)
      .whereNull('reserved_at')
      .where('available_at', '<=', now)
      .orderBy('id', 'asc')
      .lockForUpdate()
      .first()
    const expired = await db
      .table<DatabaseJobRecord>(this.table)
      .where('queue', queue)
      .whereNotNull('reserved_at')
      .where('reserved_at', '<=', now - this.retryAfter)
      .orderBy('id', 'asc')
      .lockForUpdate()
      .first()
    if (!available || !expired) return available ?? expired
    return Number(available.id) <= Number(expired.id) ? available : expired
  }

  /** Reserves the row only if nobody else changed it since we read it. */
  private async markJobAsReserved(db: DatabaseConnection, record: DatabaseJobRecord): Promise<boolean> {
    const now = this.currentTime()
    const query = db.table(this.table).where('id', record.id).where('attempts', record.attempts)
    if (record.reserved_at === null) query.whereNull('reserved_at')
    else query.where('reserved_at', record.reserved_at)
    const affected = await query.update({ reserved_at: now, attempts: Number(record.attempts) + 1 })
    if (affected === 0) return false
    record.reserved_at = now
    record.attempts = Number(record.attempts) + 1
    return true
  }

  /** Job ids are stored as numbers; getJobId() hands them out as strings. */
  private key(id: string): number | string {
    return /^\d+$/.test(id) ? Number(id) : id
  }
}
