import { randomUUID } from 'node:crypto'
import {
  ClassRegistry,
  DatabaseManager,
  EventDispatcher,
  ExceptionHandler,
  FailedJobProvider,
  type Container,
  type Job,
  type Queue,
  type QueueJob,
  type QueuePayload,
} from '@orieljs/contracts'
import { CallQueuedHandler, releaseUniqueLock } from '../CallQueuedHandler'
import type { JobContext } from '../jobs/BaseJob'
import { ensureAppClasses } from '../console/discoverJobs'
import { MissingModelError } from '../errors'
import { createPayload, optionalString, restoreJob, type QueueJobPayload } from '../payload'
import { dispatchQueueEvent, JobQueued } from '../events'
import { symbolValue, UNIQUE_LOCK, type UniqueLockSpec } from '../symbols'

/** Shared driver behaviour (Laravel's Illuminate\Queue\Queue): payload creation, queue names, the job context. */
export abstract class QueueBase implements Queue {
  protected connectionName = 'default'
  /** `queue.connections.<name>.after_commit`: work dispatched inside a transaction waits for its commit. */
  protected dispatchAfterCommit = false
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

  setDispatchAfterCommit(value: boolean): this {
    this.dispatchAfterCommit = value
    return this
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
    const payload = this.createPayload(job)
    const name = queue ?? (optionalString(job.queue) || undefined)
    return this.enqueue(job, () => this.pushed(job, payload, name, undefined, this.pushRaw(payload, name)))
  }

  async later(delaySeconds: number, job: Job, queue?: string): Promise<string> {
    await ensureAppClasses(this.container)
    const payload = this.createPayload(job)
    const name = queue ?? (optionalString(job.queue) || undefined)
    return this.enqueue(job, () => this.pushed(job, payload, name, delaySeconds, this.pushRaw(payload, name, delaySeconds)))
  }

  /**
   * A chain's next job: pushed as it was built (its payload carries the rest of the chain), then JobQueued with the job
   * restored from that payload, as Laravel dispatches it through the bus. A job whose model is gone is still queued
   * (it meets the missing model when it runs); only its event is skipped. Once the push succeeded, an error in that
   * announcement (a JobQueued listener that throws) is reported: the job that handed the chain on has finished, and
   * its wrap-up (its batch's count) goes on.
   */
  async pushChained(payload: QueueJobPayload, queue?: string, delaySeconds?: number): Promise<string> {
    const id = await this.pushRaw(payload, queue, delaySeconds ?? 0)
    if (this.container.bound(EventDispatcher)) {
      try {
        const job = await restoreJob(payload, this.container.make(ClassRegistry))
        await this.raiseJobQueued(this.getQueue(queue), id, job, payload, delaySeconds)
      } catch (error) {
        if (error instanceof MissingModelError) return id
        if (!this.container.bound(ExceptionHandler)) throw error
        await this.container.make(ExceptionHandler).report(error)
      }
    }
    return id
  }

  /** Waits for the push, then dispatches JobQueued with its id. */
  private async pushed(job: Job, payload: QueuePayload, queue: string | undefined, delay: number | undefined, push: Promise<string>): Promise<string> {
    const id = await push
    await this.raiseJobQueued(this.getQueue(queue), id, job, payload, delay)
    return id
  }

  /** Laravel's raiseJobQueuedEvent(). */
  protected async raiseJobQueued(queue: string, id: string, job: Job, payload: QueuePayload, delay: number | undefined): Promise<void> {
    await dispatchQueueEvent(this.container, new JobQueued(this.connectionName, queue, id, job, payload, delay))
  }

  /** The job's own `afterCommit`, else the connection's `after_commit`. */
  protected shouldDispatchAfterCommit(job: Job): boolean {
    return typeof job.afterCommit === 'boolean' ? job.afterCommit : this.dispatchAfterCommit
  }

  /**
   * Laravel's enqueueUsing(): pushes now, or, for a job that waits for the commit, once the database transaction open
   * here commits (resolving '' meanwhile). The payload is made first, so a job that can't be queued fails at dispatch.
   * A rollback drops the push and frees a unique job's lock, as does a push that fails after the commit.
   */
  protected async enqueue(job: Job, push: () => Promise<string>): Promise<string> {
    if (!this.shouldDispatchAfterCommit(job) || !this.container.bound(DatabaseManager)) return push()
    const lock = symbolValue<UniqueLockSpec>(job, UNIQUE_LOCK)
    const release = lock === undefined ? undefined : () => releaseUniqueLock(this.container, lock)
    let id = ''
    await this.container.make(DatabaseManager).afterCommit(async () => {
      try {
        id = await push()
      } catch (error) {
        await release?.()
        throw error
      }
    }, release)
    return id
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
