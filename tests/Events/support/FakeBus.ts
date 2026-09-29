import type { Batch, BusDispatcher, Job, PendingBatch, PendingChain } from '@orieljs/contracts'

/** Captures dispatched jobs instead of running them, so tests can prove a listener was queued, not run inline. */
export class FakeBus implements BusDispatcher {
  readonly dispatched: Job[] = []

  async dispatch(job: Job): Promise<unknown> {
    this.dispatched.push(job)
    return undefined
  }

  async dispatchSync(job: Job): Promise<unknown> {
    return job.handle()
  }

  dispatchAfterResponse(job: Job): void {
    this.dispatched.push(job)
  }

  chain(): PendingChain {
    throw new Error('not used in these tests')
  }

  batch(): PendingBatch {
    throw new Error('not used in these tests')
  }

  async findBatch(): Promise<Batch | undefined> {
    return undefined
  }
}
