import { BusDispatcher, ExceptionHandler, type Container, type Job } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { BusError } from './errors'
import { delaySeconds } from './symbols'

/**
 * What `Job.dispatch(...)` and `dispatch(job)` return (Laravel's PendingDispatch). Chain the options synchronously;
 * the job is dispatched exactly once: on the next microtask, or when awaited, whichever comes first. So both
 * `ProcessPodcast.dispatch(podcast)` and `await ProcessPodcast.dispatch(podcast).onQueue('audio')` work.
 */
export class PendingDispatch implements PromiseLike<unknown> {
  private promise: Promise<unknown> | undefined
  private observed = false
  private deferred = false
  private chained: Job[] = []
  private readonly container: Container | undefined

  /** `job` undefined: a no-op dispatch (dispatchIf(false, …)). */
  constructor(private readonly job: Job | undefined) {
    this.container = currentContainer()
    queueMicrotask(() => {
      this.execute().catch((error: unknown) => this.reportUnobserved(error))
    })
  }

  onConnection(connection: string): this {
    return this.set(() => this.job && (this.job.connection = connection))
  }

  onQueue(queue: string): this {
    return this.set(() => this.job && (this.job.queue = queue))
  }

  /** Seconds, or a Date to run at. */
  delay(delay: number | Date): this {
    return this.set(() => this.job && (this.job.delay = delaySeconds(delay)))
  }

  /** Jobs to run after this one succeeds (a chain). */
  chain(jobs: Job[]): this {
    return this.set(() => (this.chained = [...this.chained, ...jobs]))
  }

  /**
   * Inside a database transaction, push it only once the transaction commits (dropped if it rolls back), whatever the
   * connection's `after_commit` says.
   */
  afterCommit(): this {
    return this.set(() => this.job && (this.job.afterCommit = true))
  }

  /** Push it at once, even inside a transaction on an `after_commit` connection. */
  beforeCommit(): this {
    return this.set(() => this.job && (this.job.afterCommit = false))
  }

  /** Run it after the response is sent instead (sync). */
  afterResponse(): this {
    return this.set(() => (this.deferred = true))
  }

  then<R1 = unknown, R2 = never>(
    onfulfilled?: ((value: unknown) => R1 | PromiseLike<R1>) | null,
    onrejected?: ((reason: unknown) => R2 | PromiseLike<R2>) | null,
  ): Promise<R1 | R2> {
    this.observed = true
    return this.execute().then(onfulfilled, onrejected)
  }

  private set(change: () => unknown): this {
    if (this.promise) throw new BusError('This job was already dispatched: chain onQueue()/delay()/… in the same statement as dispatch().')
    change()
    return this
  }

  private execute(): Promise<unknown> {
    return (this.promise ??= this.run())
  }

  private async run(): Promise<unknown> {
    const job = this.job
    if (job === undefined) return undefined
    const container = this.container ?? currentContainer()
    if (!container) throw new BusError('dispatch() needs a running application (no container is available).')
    return container.run(async () => {
      const bus = container.make(BusDispatcher)
      if (this.deferred) return bus.dispatchAfterResponse(job)
      if (this.chained.length > 0) return bus.chain([job, ...this.chained]).dispatch()
      return bus.dispatch(job)
    })
  }

  /** A failure nobody awaited: report it instead of leaving an unhandled rejection. */
  private async reportUnobserved(error: unknown): Promise<void> {
    if (this.observed) return
    const container = this.container ?? currentContainer()
    if (container?.bound(ExceptionHandler)) await container.make(ExceptionHandler).report(error)
    else console.error(error)
  }
}
