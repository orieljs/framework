import { BusDispatcher, type Batch, type Job, type PendingBatch, type PendingBatchOptions, type PendingChain } from '@orieljs/contracts'
import { randomUUID } from 'node:crypto'
import { assert, fail } from '../assert'
import { bound, install, matchesAny, nameOf, sameJob, type CountOrFilter, type Target } from './support'

type Filter<J> = (job: J) => boolean

/** What a faked Bus.batch([...]).dispatch() recorded (Laravel's PendingBatchFake): the options Bus would store, plus the jobs. */
export interface BatchRecord extends PendingBatchOptions {
  readonly id: string
  readonly jobs: Job[]
}

class FakeBatch implements Batch {
  constructor(private readonly record: BatchRecord) {}
  get id(): string { return this.record.id }
  get name(): string { return this.record.name }
  get totalJobs(): number { return this.record.jobs.length }
  get pendingJobs(): number { return this.record.jobs.length }
  readonly failedJobs = 0
  private isCancelled = false
  progress(): number { return 0 }
  finished(): boolean { return false }
  cancelled(): boolean { return this.isCancelled }
  async cancel(): Promise<void> { this.isCancelled = true }
}

/**
 * Laravel's Bus::fake(): records dispatch/dispatchSync/dispatchAfterResponse, chains and batches instead of
 * running or queueing them. With a list, only those jobs are faked; others go to the original dispatcher.
 */
export class BusFake implements BusDispatcher {
  readonly commands: Job[] = []
  readonly commandsSync: Job[] = []
  readonly commandsAfterResponse: Job[] = []
  readonly batches: BatchRecord[] = []
  /** The rest of the chain, by the first job (Bus.chain([a, b, c]) records a with [b, c]). */
  readonly chains = new Map<Job, Job[]>()

  constructor(
    readonly dispatcher: BusDispatcher | undefined,
    private readonly jobsToFake: Target[] = [],
    private jobsToDispatch: Target[] = [],
  ) {}

  static fake(jobsToFake: Target | Target[] = []): BusFake {
    return install(BusDispatcher, new BusFake(BusFake.original(), [jobsToFake].flat()))
  }

  static fakeExcept(jobsToDispatch: Target | Target[]): BusFake {
    return install(BusDispatcher, new BusFake(BusFake.original(), [], [jobsToDispatch].flat()))
  }

  private static original(): BusDispatcher | undefined {
    const current = bound(BusDispatcher)
    return current instanceof BusFake ? current.dispatcher : current
  }

  except(jobs: Target | Target[]): this {
    this.jobsToDispatch = [...this.jobsToDispatch, ...[jobs].flat()]
    return this
  }

  // BusDispatcher ----------------------------------------------------------------------------------------

  async dispatch(job: Job): Promise<unknown> {
    if (!this.shouldFake(job)) return this.real().dispatch(job)
    this.commands.push(job)
    return undefined
  }

  async dispatchSync(job: Job): Promise<unknown> {
    if (!this.shouldFake(job)) return this.real().dispatchSync(job)
    this.commandsSync.push(job)
    return undefined
  }

  dispatchAfterResponse(job: Job): void {
    if (!this.shouldFake(job)) return this.real().dispatchAfterResponse(job)
    this.commandsAfterResponse.push(job)
  }

  /**
   * Bus's terminating callback flushes whatever BusDispatcher is bound, which is this fake: forward to the real
   * dispatcher so the after-response jobs it didn't fake still run (Laravel runs them). Faked ones never run.
   */
  async flushAfterResponse(): Promise<void> {
    await (this.dispatcher as { flushAfterResponse?(): Promise<void> } | undefined)?.flushAfterResponse?.()
  }

  chain(jobs: Job[]): PendingChain {
    const options: { connection?: string; queue?: string } = {}
    const pending: PendingChain = {
      onConnection: (connection) => {
        options.connection = connection
        return pending
      },
      onQueue: (queue) => {
        options.queue = queue
        return pending
      },
      catch: () => pending,
      dispatch: async () => {
        const [first, ...rest] = jobs
        if (first === undefined) return
        if (!this.shouldFake(first)) return this.real().chain(jobs).dispatch()
        if (options.connection !== undefined) first.connection = options.connection
        if (options.queue !== undefined) first.queue = options.queue
        this.commands.push(first)
        this.chains.set(first, rest)
      },
    }
    return pending
  }

  batch(jobs: Job[]): PendingBatch {
    const record: BatchRecord = { id: randomUUID(), jobs, name: '', allowFailures: false, then: [], catch: [], finally: [] }
    const batches = this.batches
    const pending: PendingBatch = {
      name(name) { record.name = name; return pending },
      onConnection(connection) { record.connection = connection; return pending },
      onQueue(queue) { record.queue = queue; return pending },
      allowFailures(allow = true) { record.allowFailures = allow; return pending },
      then(job) { record.then.push(job); return pending },
      catch(job) { record.catch.push(job); return pending },
      finally(job) { record.finally.push(job); return pending },
      async dispatch() {
        batches.push(record)
        return new FakeBatch(record)
      },
    }
    return pending
  }

  async findBatch(id: string): Promise<Batch | undefined> {
    const record = this.batches.find((batch) => batch.id === id)
    return record === undefined ? undefined : new FakeBatch(record)
  }

  // Assertions ---------------------------------------------------------------------------------------------

  /** Dispatched in any way (dispatch, dispatchSync or dispatchAfterResponse); a number asserts the count. */
  assertDispatched<J extends Job>(job: Target<J>, callback?: CountOrFilter<[J]>): void {
    if (typeof callback === 'number') return this.assertDispatchedTimes(job, callback)
    const count = this.dispatched(job, callback).length + this.dispatchedSync(job, callback).length + this.dispatchedAfterResponse(job, callback).length
    assert(count > 0, `The expected [${nameOf(job)}] job was not dispatched.`)
  }

  assertDispatchedTimes<J extends Job>(job: Target<J>, times = 1): void {
    const count = this.dispatched(job).length + this.dispatchedSync(job).length + this.dispatchedAfterResponse(job).length
    assert(count === times, `The expected [${nameOf(job)}] job was pushed ${count} times instead of ${times} times.`, { actual: count, expected: times })
  }

  assertNotDispatched<J extends Job>(job: Target<J>, callback?: Filter<J>): void {
    const count = this.dispatched(job, callback).length + this.dispatchedSync(job, callback).length + this.dispatchedAfterResponse(job, callback).length
    assert(count === 0, `The unexpected [${nameOf(job)}] job was dispatched.`)
  }

  assertNothingDispatched(): void {
    const all = [...this.commands, ...this.commandsSync, ...this.commandsAfterResponse].map((job) => nameOf(job))
    assert(all.length === 0, `The following jobs were dispatched unexpectedly:\n\n- ${all.join('\n- ')}`)
  }

  assertDispatchedSync<J extends Job>(job: Target<J>, callback?: CountOrFilter<[J]>): void {
    if (typeof callback === 'number') {
      const count = this.dispatchedSync(job).length
      assert(count === callback, `The expected [${nameOf(job)}] job was synchronously pushed ${count} times instead of ${callback} times.`, { actual: count, expected: callback })
      return
    }
    assert(this.dispatchedSync(job, callback).length > 0, `The expected [${nameOf(job)}] job was not dispatched synchronously.`)
  }

  assertNotDispatchedSync<J extends Job>(job: Target<J>, callback?: Filter<J>): void {
    assert(this.dispatchedSync(job, callback).length === 0, `The unexpected [${nameOf(job)}] job was dispatched synchronously.`)
  }

  assertDispatchedAfterResponse<J extends Job>(job: Target<J>, callback?: CountOrFilter<[J]>): void {
    if (typeof callback === 'number') {
      const count = this.dispatchedAfterResponse(job).length
      assert(count === callback, `The expected [${nameOf(job)}] job was pushed ${count} times instead of ${callback} times.`, { actual: count, expected: callback })
      return
    }
    assert(this.dispatchedAfterResponse(job, callback).length > 0, `The expected [${nameOf(job)}] job was not dispatched after sending the response.`)
  }

  assertNotDispatchedAfterResponse<J extends Job>(job: Target<J>, callback?: Filter<J>): void {
    assert(this.dispatchedAfterResponse(job, callback).length === 0, `The unexpected [${nameOf(job)}] job was dispatched after sending the response.`)
  }

  /** `[First, Second, new Third(1)]`: a dispatched First whose chain is exactly the rest (classes or equal instances). */
  assertChained(expectedChain: Array<Target | Job>): void {
    const [first, ...rest] = expectedChain
    if (first === undefined) fail('assertChained() needs at least one job.')
    const candidates = this.commands.filter((job) => sameJob(job, first as Target | Job))
    assert(candidates.length > 0, `The expected [${nameOf(first)}] job was not dispatched.`)
    const found = candidates.some((job) => {
      const chain = this.chains.get(job) ?? []
      return chain.length === rest.length && chain.every((link, index) => sameJob(link, rest[index] as Target | Job))
    })
    assert(found, `The expected chain [${expectedChain.map(nameOf).join(', ')}] was not dispatched.`)
  }

  assertDispatchedWithoutChain<J extends Job>(job: Target<J>, callback?: Filter<J>): void {
    const jobs = this.dispatched(job, callback)
    assert(jobs.length > 0, `The expected [${nameOf(job)}] job was not dispatched.`)
    assert(jobs.some((dispatched) => (this.chains.get(dispatched) ?? []).length === 0), `The expected [${nameOf(job)}] job was dispatched with a chain.`)
  }

  /** A batch was dispatched that passes the check. */
  assertBatched(callback: (batch: BatchRecord) => boolean): void {
    assert(this.batches.some(callback), 'The expected batch was not dispatched.')
  }

  assertBatchCount(count: number): void {
    assert(this.batches.length === count, `${this.batches.length} batches were dispatched instead of ${count}.`, { actual: this.batches.length, expected: count })
  }

  assertNothingBatched(): void {
    assert(this.batches.length === 0, 'Batched jobs were dispatched unexpectedly.')
  }

  dispatched<J extends Job>(job: Target<J>, callback?: Filter<J>): J[] {
    return filter(this.commands, job, callback)
  }

  dispatchedSync<J extends Job>(job: Target<J>, callback?: Filter<J>): J[] {
    return filter(this.commandsSync, job, callback)
  }

  dispatchedAfterResponse<J extends Job>(job: Target<J>, callback?: Filter<J>): J[] {
    return filter(this.commandsAfterResponse, job, callback)
  }

  hasDispatched<J extends Job>(job: Target<J>): boolean {
    return this.dispatched(job).length > 0
  }

  private shouldFake(job: Job): boolean {
    if (matchesAny(job, this.jobsToDispatch)) return false
    return this.jobsToFake.length === 0 || matchesAny(job, this.jobsToFake)
  }

  private real(): BusDispatcher {
    if (this.dispatcher === undefined) fail('Bus.fake() was given jobs to fake, but there is no real BusDispatcher for the others.')
    return this.dispatcher
  }
}

function filter<J>(jobs: Job[], target: Target<J>, callback?: Filter<J>): J[] {
  return (jobs.filter((job) => matchesAny(job, [target as Target])) as J[]).filter((job) => callback === undefined || callback(job))
}
