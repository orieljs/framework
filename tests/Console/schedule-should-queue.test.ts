import type { BusDispatcher as BusDispatcherContract, Job, ShouldQueue } from '@orieljs/contracts'
import { BusDispatcher } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { ScheduleImpl } from '@orieljs/console'
import { expect, test } from 'vitest'

function fakeBus() {
  const queued: Job[] = []
  const ranNow: Job[] = []
  const bus: BusDispatcherContract = {
    dispatch: async (job) => void queued.push(job),
    dispatchSync: async (job) => void ranNow.push(job),
    dispatchAfterResponse: () => {},
    chain: () => ({}) as never,
    batch: () => ({}) as never,
    findBatch: async () => undefined,
  }
  const container = new Container()
  container.instance(BusDispatcher, bus)
  return { container, queued, ranNow }
}

/** Laravel's `class SendReport implements ShouldQueue`, scheduled with Schedule::job(). */
class SendReport implements Job, ShouldQueue {
  readonly shouldQueue = true
  declare queue?: string
  handle() {
    return undefined
  }
}

class Prune implements Job {
  handle() {
    return undefined
  }
}

test('Schedule.job() queues a job that implements ShouldQueue, with the queue override', async () => {
  const { container, queued, ranNow } = fakeBus()
  const job = new SendReport()
  await container.run(() => new ScheduleImpl().job(job, 'reports').run())
  expect(queued).toEqual([job])
  expect(ranNow).toEqual([])
  expect(job.queue).toBe('reports')
})

test('Schedule.job() still runs a job without the marker now', async () => {
  const { container, queued, ranNow } = fakeBus()
  const job = new Prune()
  await container.run(() => new ScheduleImpl().job(job).run())
  expect(ranNow).toEqual([job])
  expect(queued).toEqual([])
})
