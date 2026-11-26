import { token } from './Container'

/** Options a job class may declare as public fields. Their presence (or implementing ShouldQueue) makes things queueable. */
export interface ShouldQueue {
  /**
   * Marks the class as queued at run time: `implements ShouldQueue` leaves no trace once compiled, so the interface
   * asks for `readonly shouldQueue = true`. Jobs, listeners, mailables and notifications carrying it are queued.
   */
  readonly shouldQueue: true
  connection?: string
  queue?: string
  /** Seconds. */
  delay?: number
  tries?: number
  /** Seconds, or a per-attempt list. */
  backoff?: number | number[]
  /** Seconds. */
  timeout?: number
  /**
   * Dispatched inside a database transaction, it's pushed only once the transaction commits, and dropped if it rolls
   * back; false pushes it at once. Unset, the connection's `after_commit` decides.
   */
  afterCommit?: boolean
  /**
   * Laravel's ShouldBeUnique: while a job with this id is pending, another one is dropped. A queued listener's
   * receives the event (Laravel 13); a number is used as its string.
   */
  uniqueId?(...args: never[]): string | number
}

/** A job: public fields are its serialized data; handle() runs on the worker (inject() works inside it). */
export interface Job extends Partial<ShouldQueue> {
  handle(): unknown | Promise<unknown>
  failed?(error: unknown): void | Promise<void>
}

export interface QueuePayload {
  uuid: string
  /** ClassRegistry name. */
  job: string
  displayName: string
  data: Record<string, unknown>
  attempts: number
  maxTries?: number
  backoff?: number[]
  timeout?: number
  /** Unix ms. */
  pushedAt: number
  batchId?: string
  chain?: QueuePayload[]
  /** Unix ms after which the job fails instead of retrying. */
  retryUntil?: number
  /** Mark the job failed (instead of releasing it) when it times out. */
  failOnTimeout?: boolean
}

export interface QueueJob {
  getJobId(): string
  getQueue(): string
  payload(): QueuePayload
  attempts(): number
  delete(): Promise<void>
  release(delaySeconds?: number): Promise<void>
  /** Marks as failed: stores it via FailedJobProvider and calls job.failed(). */
  fail(error: unknown): Promise<void>
  isDeleted(): boolean
  isReleased(): boolean
}

export interface Queue {
  push(job: Job, queue?: string): Promise<string>
  later(delaySeconds: number, job: Job, queue?: string): Promise<string>
  pushRaw(payload: QueuePayload, queue?: string, delaySeconds?: number): Promise<string>
  pop(queue?: string): Promise<QueueJob | undefined>
  size(queue?: string): Promise<number>
  clear(queue?: string): Promise<number>
}

/** What Queue.before() and after() callbacks receive: Laravel's JobProcessing and JobProcessed events. */
export interface QueueJobEvent {
  readonly connectionName: string
  readonly job: QueueJob
}

/** What Queue.failing() callbacks receive: Laravel's JobFailed event. */
export interface QueueJobFailedEvent extends QueueJobEvent {
  readonly exception: unknown
}

export interface QueueManager extends Queue {
  connection(name?: string): Queue
  extend(driver: string, factory: (config: Record<string, unknown>) => Queue): void
  /** Laravel's Queue::before(): listens for JobProcessing, before each job runs. */
  before(callback: (event: QueueJobEvent) => unknown): void
  /** Laravel's Queue::after(): listens for JobProcessed, after each job that ran. */
  after(callback: (event: QueueJobEvent) => unknown): void
  /** Laravel's Queue::failing(): listens for JobFailed, when a job has failed for good. */
  failing(callback: (event: QueueJobFailedEvent) => unknown): void
}
export const QueueManager = token<QueueManager>('Queue.Manager')

export interface FailedJob {
  id: string
  connection: string
  queue: string
  payload: QueuePayload
  exception: string
  failedAt: Date
}

export interface FailedJobProvider {
  log(connection: string, queue: string, payload: QueuePayload, error: unknown): Promise<string>
  all(): Promise<FailedJob[]>
  find(id: string): Promise<FailedJob | undefined>
  forget(id: string): Promise<boolean>
  flush(): Promise<void>
}
export const FailedJobProvider = token<FailedJobProvider>('Queue.FailedJobProvider')
