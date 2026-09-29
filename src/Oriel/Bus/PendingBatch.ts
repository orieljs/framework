import {
  BatchRepository,
  QueueManager,
  type Batch,
  type Container,
  type Job,
  type PendingBatch as PendingBatchContract,
  type PendingBatchOptions,
} from '@orieljs/contracts'
import { BatchingUnavailableError, QueueUnavailableError } from './errors'
import { optionalString } from './symbols'

/** Bus.batch([...]): stores the batch, then queues every job with its batchId. */
export class PendingBatch implements PendingBatchContract {
  private batchName = ''
  private connection: string | undefined
  private queue: string | undefined
  private failuresAllowed = false
  private readonly thenCallbacks: Job[] = []
  private readonly catchCallbacks: Job[] = []
  private readonly finallyCallbacks: Job[] = []

  constructor(
    private readonly container: Container,
    private readonly jobs: Job[],
  ) {}

  name(name: string): this {
    this.batchName = name
    return this
  }

  onConnection(connection: string): this {
    this.connection = connection
    return this
  }

  onQueue(queue: string): this {
    this.queue = queue
    return this
  }

  allowFailures(allow = true): this {
    this.failuresAllowed = allow
    return this
  }

  /** Dispatched once every job has succeeded. */
  then(job: Job): this {
    this.thenCallbacks.push(job)
    return this
  }

  /** Dispatched on the first job failure. */
  catch(job: Job): this {
    this.catchCallbacks.push(job)
    return this
  }

  /** Dispatched once every job has run exactly once, whatever the outcome. */
  finally(job: Job): this {
    this.finallyCallbacks.push(job)
    return this
  }

  /**
   * Stores the batch and pushes its jobs. On the sync connection a failing job's error is rethrown after every job
   * has been pushed, so the batch's counters still add up.
   */
  async dispatch(): Promise<Batch> {
    if (!this.container.bound(BatchRepository)) throw new BatchingUnavailableError()
    if (!this.container.bound(QueueManager)) throw new QueueUnavailableError()
    const repository = this.container.make(BatchRepository)
    const options: PendingBatchOptions = {
      name: this.batchName,
      then: this.thenCallbacks,
      catch: this.catchCallbacks,
      finally: this.finallyCallbacks,
      allowFailures: this.failuresAllowed,
    }
    if (this.connection !== undefined) options.connection = this.connection
    if (this.queue !== undefined) options.queue = this.queue
    const batch = await repository.store(options)

    if (this.jobs.length === 0) {
      await repository.markAsFinished(batch.id)
      return (await repository.find(batch.id))!
    }

    await repository.incrementTotalJobs(batch.id, this.jobs.length)
    const manager = this.container.make(QueueManager)
    const errors: unknown[] = []
    for (const job of this.jobs) {
      ;(job as { batchId?: string }).batchId = batch.id
      try {
        await manager
          .connection(this.connection ?? (optionalString(job.connection) || undefined))
          .push(job, this.queue ?? (optionalString(job.queue) || undefined))
      } catch (error) {
        errors.push(error)
      }
    }
    if (errors.length > 0) throw errors[0]
    return (await repository.find(batch.id))!
  }
}
