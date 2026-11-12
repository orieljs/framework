import { randomUUID } from 'node:crypto'
import { ClassRegistry, ExceptionHandler, FailedJobProvider, type Container, type Job, type Queue, type QueueJob, type QueuePayload } from '@orieljs/contracts'
import { CallQueuedHandler } from '../CallQueuedHandler'
import type { JobContext } from '../jobs/BaseJob'
import { ensureAppClasses } from '../console/discoverJobs'
import { createPayload, optionalString, type QueueJobPayload } from '../payload'

/** Shared driver behaviour (Laravel's Illuminate\Queue\Queue): payload creation, queue names, the job context. */
export abstract class QueueBase implements Queue {
  protected connectionName = 'default'
  protected readonly handler: CallQueuedHandler

  constructor(
    protected readonly container: Container,
    protected readonly defaultQueue = 'default',
  ) {
    this.handler = new CallQueuedHandler(container)
  }

  setConnectionName(name: string): this {
    this.connectionName = name
    return this
  }

  getConnectionName(): string {
    return this.connectionName
  }

  /** The queue name to use: the given one, else the connection's default. */
  getQueue(queue?: string): string {
    return optionalString(queue) || this.defaultQueue
  }

  createPayload(job: Job): QueueJobPayload {
    return createPayload(job, this.container.make(ClassRegistry))
  }

  async push(job: Job, queue?: string): Promise<string> {
    await ensureAppClasses(this.container)
    return this.pushRaw(this.createPayload(job), queue ?? (optionalString(job.queue) || undefined))
  }

  async later(delaySeconds: number, job: Job, queue?: string): Promise<string> {
    await ensureAppClasses(this.container)
    return this.pushRaw(this.createPayload(job), queue ?? (optionalString(job.queue) || undefined), delaySeconds)
  }

  abstract pushRaw(payload: QueuePayload, queue?: string, delaySeconds?: number): Promise<string>
  abstract pop(queue?: string): Promise<QueueJob | undefined>
  abstract size(queue?: string): Promise<number>
  abstract clear(queue?: string): Promise<number>

  /** Closes network connections (redis). No-op by default. */
  async disconnect(): Promise<void> {}

  /**
   * A row whose payload can't be decoded can never run: record it as failed (with a minimal payload holding the raw
   * text) and report the original error. If the failed-job provider throws, that error propagates so the caller
   * keeps the row (it is retried after retry_after) instead of losing the payload. With no provider bound the row
   * is only reported, like Laravel. A reporter failure never blocks the move.
   */
  protected async failCorrupt(queue: string, raw: string, error: unknown): Promise<void> {
    const payload = { uuid: randomUUID(), displayName: 'CorruptPayload', job: 'CorruptPayload', data: { raw } } as unknown as QueuePayload
    try {
      if (this.container.bound(FailedJobProvider)) await this.container.make(FailedJobProvider).log(this.connectionName, queue, payload, error)
    } finally {
      try {
        if (this.container.bound(ExceptionHandler)) await this.container.make(ExceptionHandler).report(error)
      } catch (reportingError) {
        console.error(reportingError)
      }
    }
  }

  protected jobContext(): JobContext {
    return { container: this.container, handler: this.handler, connectionName: this.connectionName }
  }

  /** Unix seconds, like Laravel's availableAt()/currentTime(). */
  protected currentTime(): number {
    return Math.floor(Date.now() / 1000)
  }
}
