import { randomUUID } from 'node:crypto'
import { QueueManager, type Job, type Queue, type QueueJob, type QueueJobEvent, type QueueJobFailedEvent, type QueuePayload } from '@orieljs/contracts'
import { assert, fail } from '../assert'
import { bound, install, matchesAny, nameOf, sameJob, type CountOrFilter, type Target } from './support'

/** The Queue/Bus protocol key where Bus's PendingChain stores the rest of a chain on the first job. */
const CHAIN = Symbol.for('oriel:queue.chain')

/** One push: the job (or raw payload), where it went, and when. */
export interface PushedJob {
  job: Job | QueuePayload
  raw: boolean
  connection: string | undefined
  queue: string | undefined
  delay: number | undefined
}

type Filter<J> = (job: J, queue: string | undefined, connection: string | undefined) => boolean

/**
 * Laravel's Queue::fake(): records push/later/pushRaw (on any connection) instead of queueing. Jobs that Bus
 * dispatches to a queue land here too, because Bus resolves QueueManager when it queues.
 */
export class QueueFake implements QueueManager {
  readonly jobs: PushedJob[] = []

  constructor(
    readonly manager: QueueManager | undefined,
    private readonly jobsToFake: Target[] = [],
    private jobsToPush: Target[] = [],
  ) {}

  static fake(jobsToFake: Target | Target[] = []): QueueFake {
    return install(QueueManager, new QueueFake(QueueFake.original(), [jobsToFake].flat()))
  }

  static fakeExcept(jobsToPush: Target | Target[]): QueueFake {
    return install(QueueManager, new QueueFake(QueueFake.original(), [], [jobsToPush].flat()))
  }

  private static original(): QueueManager | undefined {
    const current = bound(QueueManager)
    return current instanceof QueueFake ? current.manager : current
  }

  except(jobs: Target | Target[]): this {
    this.jobsToPush = [...this.jobsToPush, ...[jobs].flat()]
    return this
  }

  // QueueManager ---------------------------------------------------------------------------------------------

  /**
   * A recording view of the connection (pushes remember its name). Its size()/clear() only see the jobs pushed
   * through that connection name (no name: the jobs pushed without one, i.e. through the manager or connection()).
   */
  connection(name?: string): Queue {
    return {
      push: (job, queue) => this.record(name, job, queue, undefined),
      later: (delay, job, queue) => this.record(name, job, queue, delay),
      pushRaw: (payload, queue, delay) => this.recordRaw(name, payload, queue, delay),
      pop: (queue) => this.pop(queue),
      size: async (queue) => this.jobs.filter((pushed) => this.on(pushed, queue, { name })).length,
      clear: async (queue) => this.remove(queue, { name }),
    }
  }

  push(job: Job, queue?: string): Promise<string> {
    return this.record(undefined, job, queue, undefined)
  }

  later(delaySeconds: number, job: Job, queue?: string): Promise<string> {
    return this.record(undefined, job, queue, delaySeconds)
  }

  pushRaw(payload: QueuePayload, queue?: string, delaySeconds?: number): Promise<string> {
    return this.recordRaw(undefined, payload, queue, delaySeconds)
  }

  async pop(_queue?: string): Promise<QueueJob | undefined> {
    return undefined
  }

  /** Jobs on `queue` (every queue when omitted), whatever connection they were pushed on, like Laravel's fake. */
  async size(queue?: string): Promise<number> {
    return this.jobs.filter((pushed) => this.on(pushed, queue)).length
  }

  /** Removes the jobs size() counts and returns how many. */
  async clear(queue?: string): Promise<number> {
    return this.remove(queue)
  }

  extend(_driver: string, _factory: (config: Record<string, unknown>) => Queue): void {}

  /** The real manager's, so a job pushed past the fake still reaches the callback. */
  before(callback: (event: QueueJobEvent) => unknown): void {
    this.manager?.before(callback)
  }

  after(callback: (event: QueueJobEvent) => unknown): void {
    this.manager?.after(callback)
  }

  failing(callback: (event: QueueJobFailedEvent) => unknown): void {
    this.manager?.failing(callback)
  }

  // Assertions ---------------------------------------------------------------------------------------------

  /** Pushed at least once; a number asserts the count; a filter gets (job, queue, connection). */
  assertPushed<J extends Job>(job: Target<J>, callback?: CountOrFilter<[J, string | undefined, string | undefined]>): void {
    if (typeof callback === 'number') return this.assertPushedTimes(job, callback)
    assert(this.pushed(job, callback).length > 0, `The expected [${nameOf(job)}] job was not pushed.`)
  }

  assertPushedTimes<J extends Job>(job: Target<J>, times = 1): void {
    const count = this.pushed(job).length
    assert(count === times, `The expected [${nameOf(job)}] job was pushed ${count} times instead of ${times} times.`, { actual: count, expected: times })
  }

  assertPushedOn<J extends Job>(queue: string, job: Target<J>, callback?: Filter<J>): void {
    this.assertPushed(job, (pushed: J, on: string | undefined, connection: string | undefined) => on === queue && (callback === undefined || callback(pushed, on, connection)))
  }

  assertNotPushed<J extends Job>(job: Target<J>, callback?: Filter<J>): void {
    assert(this.pushed(job, callback).length === 0, `The unexpected [${nameOf(job)}] job was pushed.`)
  }

  assertNothingPushed(): void {
    const names = this.jobs.map((pushed) => this.nameOf(pushed))
    assert(names.length === 0, `The following jobs were pushed unexpectedly:\n\n- ${names.join('\n- ')}`)
  }

  assertCount(expected: number): void {
    assert(this.jobs.length === expected, `Expected ${expected} jobs to be pushed, but found ${this.jobs.length} instead.`, { actual: this.jobs.length, expected })
  }

  /** The job was pushed with exactly this chain (Bus stores it on the first job under the protocol key). */
  assertPushedWithChain<J extends Job>(job: Target<J>, expectedChain: Array<Target | Job>, callback?: Filter<J>): void {
    const jobs = this.pushed(job, callback)
    assert(jobs.length > 0, `The expected [${nameOf(job)}] job was not pushed.`)
    const found = jobs.some((pushed) => {
      const chain = chainOf(pushed)
      return chain.length === expectedChain.length && chain.every((link, index) => sameJob(link, expectedChain[index] as Target | Job))
    })
    assert(found, `The expected chain was not pushed with [${nameOf(job)}].`)
  }

  assertPushedWithoutChain<J extends Job>(job: Target<J>, callback?: Filter<J>): void {
    const jobs = this.pushed(job, callback)
    assert(jobs.length > 0, `The expected [${nameOf(job)}] job was not pushed.`)
    assert(jobs.some((pushed) => chainOf(pushed).length === 0), `The expected [${nameOf(job)}] job was pushed with a chain.`)
  }

  /** Pushed jobs matching the target (raw payloads match by their registry name or display name). */
  pushed<J extends Job>(job: Target<J>, callback?: Filter<J>): J[] {
    return this.jobs
      .filter((pushed) => this.targets(pushed, job) && (callback === undefined || callback(pushed.job as J, pushed.queue, pushed.connection)))
      .map((pushed) => pushed.job as J)
  }

  hasPushed<J extends Job>(job: Target<J>): boolean {
    return this.pushed(job).length > 0
  }

  // Internals ----------------------------------------------------------------------------------------------

  private async record(connection: string | undefined, job: Job, queue: string | undefined, delay: number | undefined): Promise<string> {
    if (!this.shouldFake(job)) {
      const real = this.real().connection(connection)
      return delay === undefined ? real.push(job, queue) : real.later(delay, job, queue)
    }
    this.jobs.push({ job, raw: false, connection, queue, delay })
    return randomUUID()
  }

  private async recordRaw(connection: string | undefined, payload: QueuePayload, queue: string | undefined, delay: number | undefined): Promise<string> {
    this.jobs.push({ job: payload, raw: true, connection, queue, delay })
    return payload.uuid
  }

  /** The job is on `queue` (any when undefined) and, when `connection` is given, was pushed on that connection name. */
  private on(pushed: PushedJob, queue: string | undefined, connection?: { name: string | undefined }): boolean {
    return (queue === undefined || pushed.queue === queue) && (connection === undefined || pushed.connection === connection.name)
  }

  private remove(queue: string | undefined, connection?: { name: string | undefined }): number {
    const before = this.jobs.length
    const kept = this.jobs.filter((pushed) => !this.on(pushed, queue, connection))
    this.jobs.splice(0, this.jobs.length, ...kept)
    return before - kept.length
  }

  private targets(pushed: PushedJob, target: Target): boolean {
    if (!pushed.raw) return matchesAny(pushed.job, [target])
    const payload = pushed.job as QueuePayload
    const name = nameOf(target)
    return payload.job === name || payload.displayName === name
  }

  private nameOf(pushed: PushedJob): string {
    return pushed.raw ? (pushed.job as QueuePayload).displayName : nameOf(pushed.job)
  }

  private shouldFake(job: Job): boolean {
    if (matchesAny(job, this.jobsToPush)) return false
    return this.jobsToFake.length === 0 || matchesAny(job, this.jobsToFake)
  }

  private real(): QueueManager {
    if (this.manager === undefined) fail('Queue.fake() was given jobs to fake, but there is no real QueueManager for the others.')
    return this.manager
  }
}

function chainOf(job: Job): Job[] {
  const chain = (job as unknown as Record<symbol, { jobs?: Job[] } | undefined>)[CHAIN]
  return chain?.jobs ?? []
}
