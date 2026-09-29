import type { DatabaseConnection, FailedJob, FailedJobProvider, QueuePayload } from '@orieljs/contracts'
import { decodePayload, encodePayload } from '../payload'

interface FailedJobRow {
  id: number | string
  uuid: string
  connection: string
  queue: string
  payload: string
  exception: string
  failed_at: string | Date
}

/** `YYYY-MM-DD HH:MM:SS` in UTC: a value every driver accepts for a timestamp column. */
export function formatTimestamp(date: Date): string {
  return date.toISOString().slice(0, 19).replace('T', ' ')
}

function parseTimestamp(value: string | Date): Date {
  if (value instanceof Date) return value
  return new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : `${value.replace(' ', 'T')}Z`)
}

/** Like PHP's (string) $exception: the stack when there is one. */
export function describeError(error: unknown): string {
  if (error instanceof Error) return error.stack ?? `${error.name}: ${error.message}`
  return String(error)
}

/** Laravel's DatabaseUuidFailedJobProvider (`database-uuids`): failed jobs are identified by the payload uuid. */
export class DatabaseFailedJobProvider implements FailedJobProvider {
  constructor(
    private readonly database: () => DatabaseConnection,
    private readonly table = 'failed_jobs',
  ) {}

  async log(connection: string, queue: string, payload: QueuePayload, error: unknown): Promise<string> {
    await this.database().table(this.table).insert({
      uuid: payload.uuid,
      connection,
      queue,
      payload: encodePayload(payload),
      exception: describeError(error),
      failed_at: formatTimestamp(new Date(Date.now())),
    })
    return payload.uuid
  }

  async all(): Promise<FailedJob[]> {
    const rows = await this.database().table<FailedJobRow>(this.table).orderBy('id', 'desc').get()
    return rows.all().map((row) => this.toFailedJob(row))
  }

  async find(id: string): Promise<FailedJob | undefined> {
    const row = await this.database().table<FailedJobRow>(this.table).where('uuid', id).first()
    return row ? this.toFailedJob(row) : undefined
  }

  async forget(id: string): Promise<boolean> {
    return (await this.database().table(this.table).where('uuid', id).delete()) > 0
  }

  async flush(): Promise<void> {
    await this.database().table(this.table).delete()
  }

  private toFailedJob(row: FailedJobRow): FailedJob {
    return {
      id: row.uuid,
      connection: row.connection,
      queue: row.queue,
      payload: decodePayload(row.payload),
      exception: row.exception,
      failedAt: parseTimestamp(row.failed_at),
    }
  }
}
