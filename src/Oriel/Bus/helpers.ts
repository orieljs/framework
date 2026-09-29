import { BusDispatcher, type Job } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { PendingDispatch } from './PendingDispatch'

/** Laravel's dispatch() helper: queued when the job is queueable, else run now. Dispatched once, awaited or not. */
export function dispatch(job: Job): PendingDispatch {
  return new PendingDispatch(job)
}

/** Laravel's dispatch_sync(). */
export function dispatchSync(job: Job): Promise<unknown> {
  return inject(BusDispatcher).dispatchSync(job)
}
