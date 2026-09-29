import { token } from './Container'
import type { Job } from './Queue'

export interface Batch {
  readonly id: string
  readonly name: string
  readonly totalJobs: number
  readonly pendingJobs: number
  readonly failedJobs: number
  progress(): number
  finished(): boolean
  cancelled(): boolean
  cancel(): Promise<void>
}

export interface PendingChain {
  onConnection(connection: string): this
  onQueue(queue: string): this
  /** Runs as a job if any job in the chain fails. Callbacks are jobs, because closures can't be serialized. */
  catch(job: Job): this
  dispatch(): Promise<void>
}

export interface PendingBatch {
  name(name: string): this
  onConnection(connection: string): this
  onQueue(queue: string): this
  allowFailures(allow?: boolean): this
  then(job: Job): this
  catch(job: Job): this
  finally(job: Job): this
  dispatch(): Promise<Batch>
}

export interface BusDispatcher {
  /** Queues it when the job is queueable (implements ShouldQueue / declares queue options), otherwise runs it now. */
  dispatch(job: Job): Promise<unknown>
  dispatchSync(job: Job): Promise<unknown>
  /** Runs after the current response is sent (or the current job finishes). */
  dispatchAfterResponse(job: Job): void
  chain(jobs: Job[]): PendingChain
  batch(jobs: Job[]): PendingBatch
  findBatch(id: string): Promise<Batch | undefined>
}
export const BusDispatcher = token<BusDispatcher>('Bus.Dispatcher')

/** What PendingBatch hands to the repository. Callbacks are jobs, because closures can't be serialized. */
export interface PendingBatchOptions {
  name: string
  then: Job[]
  catch: Job[]
  finally: Job[]
  allowFailures: boolean
  connection?: string
  queue?: string
}

/** Stores batches and runs their bookkeeping (Laravel's BatchRepository). Bound by the Queue component. */
export interface BatchRepository {
  store(options: PendingBatchOptions): Promise<Batch>
  find(id: string): Promise<Batch | undefined>
  /** Adds `amount` to both total and pending jobs, before the jobs are pushed. */
  incrementTotalJobs(id: string, amount: number): Promise<void>
  /** A batched job succeeded: decrement pending, then run then/finally callbacks when due. */
  recordSuccessfulJob(id: string, jobUuid: string): Promise<void>
  /** A batched job failed for good: count it, cancel unless failures are allowed, run catch/finally when due. */
  recordFailedJob(id: string, jobUuid: string, error: unknown): Promise<void>
  markAsFinished(id: string): Promise<void>
  cancel(id: string): Promise<void>
  delete(id: string): Promise<void>
}
export const BatchRepository = token<BatchRepository>('Queue.BatchRepository')
