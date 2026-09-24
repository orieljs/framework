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
