import {
  BatchRepository,
  BusDispatcher,
  ConfigRepository,
  DatabaseManager,
  ExceptionHandler,
  FailedJobProvider,
  QueueManager as QueueManagerToken,
  type QueueJob,
} from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import type { Container } from '@orieljs/container'
import { BusError, dispatch, Dispatchable, Dispatcher, dispatchSync, isQueueable, Queueable } from '@orieljs/bus'
import { createPayload, DatabaseBatchRepository, DatabaseFailedJobProvider, QueueManager } from '@orieljs/queue'
import { HttpResponse, type ClassRegistry } from '@orieljs/support'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { FakeDatabaseManager } from '../Queue/support/FakeDatabase'
import { makeContainer } from '../Queue/support/fixtures'

const log: string[] = []
let container: Container
let registry: ClassRegistry
let db: FakeDatabaseManager
let manager: QueueManager
let bus: Dispatcher
let now: number

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 5))

let constructed = 0
class SendEmail extends Queueable {
  constructor(public to: string) {
    super()
    constructed++
  }
  handle() {
    log.push(`email ${this.to}`)
  }
}

class Calculate extends Dispatchable {
  constructor(
    public a: number,
    public b: number,
  ) {
    super()
  }
  handle() {
    log.push('calculate')
    return this.a + this.b
  }
}

class Step extends Queueable {
  constructor(public name: string) {
    super()
  }
  handle() {
    log.push(this.name)
  }
}

beforeEach(() => {
  log.length = 0
  constructed = 0
  now = Date.UTC(2026, 8, 25, 10, 0, 0)
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  ;({ container, registry } = makeContainer())
  db = new FakeDatabaseManager()
  container.instance(DatabaseManager, db)
  container.instance(
    ConfigRepository,
    new Repository({ queue: { default: 'database', connections: { sync: { driver: 'sync' }, database: { driver: 'database', queue: 'default' } } } }),
  )
  manager = new QueueManager(container)
  container.instance(QueueManagerToken, manager)
  container.instance(FailedJobProvider, new DatabaseFailedJobProvider(() => db.connection()))
  container.instance(BatchRepository, new DatabaseBatchRepository(container, () => db.connection()))
  bus = new Dispatcher(container)
  container.instance(BusDispatcher, bus)
})
afterEach(() => {
  vi.restoreAllMocks()
})

/** Pops the next database job and runs it, like one worker iteration. */
async function work(queue?: string): Promise<QueueJob> {
  const job = (await manager.connection('database').pop(queue))!
  await container.run(() => (job as unknown as { fire(): Promise<void> }).fire())
  return job
}

describe('Job.dispatch()', () => {
  test('queues a Queueable job and resolves to its id when awaited', async () => {
    const id = await container.run(() => SendEmail.dispatch('ada@example.com'))
    expect(id).toBe('1')
    expect(JSON.parse(String(db.rows('jobs')[0]!.payload))).toMatchObject({ job: 'SendEmail', data: { to: 'ada@example.com' } })
  })

  test('dispatches exactly once, awaited or not', async () => {
    const pending = container.run(() => SendEmail.dispatch('once@example.com'))
    await settle()
    expect(db.rows('jobs')).toHaveLength(1)
    expect(await pending).toBe('1')
    expect(await pending).toBe('1')
    expect(db.rows('jobs')).toHaveLength(1)
  })

  test('onConnection() / onQueue() / delay() configure it in the same statement', async () => {
    await container.run(() => SendEmail.dispatch('a').onConnection('database').onQueue('emails').delay(30))
    await container.run(() => SendEmail.dispatch('b').delay(new Date(now + 60_000)))
    expect(db.rows('jobs').map((row) => [row.queue, row.available_at])).toEqual([
      ['emails', now / 1000 + 30],
      ['default', now / 1000 + 60],
    ])
  })

  test('changing a dispatch after it went out throws', async () => {
    const pending = container.run(() => SendEmail.dispatch('late'))
    await pending
    expect(() => pending.onQueue('too-late')).toThrow(BusError)
  })

  test('dispatchIf() / dispatchUnless() only build and dispatch the job when the condition allows', async () => {
    await container.run(() => SendEmail.dispatchIf(false, 'no'))
    await container.run(() => SendEmail.dispatchUnless(() => true, 'no').onQueue('x'))
    expect(constructed).toBe(0)
    await container.run(() => SendEmail.dispatchIf(() => true, 'yes'))
    await container.run(() => SendEmail.dispatchUnless(false, 'yes too'))
    expect(db.rows('jobs')).toHaveLength(2)
  })

  test('a Dispatchable (not Queueable) job runs now and resolves to handle()\'s result', async () => {
    expect(await container.run(() => Calculate.dispatch(2, 3))).toBe(5)
    expect(db.rows('jobs')).toEqual([])
  })

  test('dispatchSync() runs a queued job now, on the sync connection', async () => {
    await container.run(() => SendEmail.dispatchSync('now@example.com'))
    expect(log).toEqual(['email now@example.com'])
    expect(db.rows('jobs')).toEqual([])
  })

  test('afterResponse() and dispatchAfterResponse() defer the job until the flush', async () => {
    await container.run(() => SendEmail.dispatch('deferred').afterResponse())
    container.run(() => SendEmail.dispatchAfterResponse('also deferred'))
    expect(log).toEqual([])
    await bus.flushAfterResponse()
    expect(log).toEqual(['email deferred', 'email also deferred'])
  })

  test('chain() runs the jobs one after another', async () => {
    container.make(ConfigRepository).set('queue.default', 'sync')
    await container.run(() => Step.dispatch('one').chain([new Step('two'), new Step('three')]))
    expect(log).toEqual(['one', 'two', 'three'])
  })

  test('an unobserved failure is reported to the ExceptionHandler', async () => {
    const reported: unknown[] = []
    container.instance(ExceptionHandler, { report: async (error: unknown) => void reported.push(error), shouldReport: () => true, render: async () => new HttpResponse() })
    class Unserializable extends Queueable {
      callback = () => 1
      handle() {}
    }
    container.run(() => Unserializable.dispatch())
    await settle()
    expect(reported).toHaveLength(1)
    expect((reported[0] as Error).message).toMatch(/function can't be queued/)
  })
})

describe('inside handle()', () => {
  test('attempts(), release(), delete() and fail() act on the queue job', async () => {
    const seen: number[] = []
    class Careful extends Queueable {
      constructor(public mode: 'release' | 'delete' | 'fail') {
        super()
      }
      async handle() {
        seen.push(this.attempts())
        if (this.mode === 'release') await this.release(10)
        if (this.mode === 'delete') await this.delete()
        if (this.mode === 'fail') await this.fail(new Error('nope'))
      }
    }
    await container.run(() => Careful.dispatch('release'))
    await work()
    expect(db.rows('jobs')[0]).toMatchObject({ attempts: 1, available_at: now / 1000 + 10 })
    now += 10_000
    await work()
    expect(seen).toEqual([1, 2])

    db.rows('jobs').length = 0
    await container.run(() => Careful.dispatch('delete'))
    const deleted = await work()
    expect(deleted.isDeleted()).toBe(true)
    await container.run(() => Careful.dispatch('fail'))
    await work()
    expect(db.rows('failed_jobs')).toHaveLength(1)
  })

  test('outside a queue, attempts() is 1 and the queue methods do nothing', async () => {
    const job = new Step('direct')
    expect(job.attempts()).toBe(1)
    await job.release()
    await job.fail()
    expect(job.queueJob()).toBeUndefined()
  })

  test('batch() returns the job\'s batch', async () => {
    const batches: unknown[] = []
    class InBatch extends Queueable {
      async handle() {
        batches.push(await this.batch())
      }
    }
    container.make(ConfigRepository).set('queue.default', 'sync')
    const batch = await container.run(() => bus.batch([new InBatch()]).name('Nightly').dispatch())
    expect(batches).toHaveLength(1)
    expect((batches[0] as { id: string }).id).toBe(batch.id)
    expect(await new InBatch().batch()).toBeUndefined()
  })
})

describe('queued batch callbacks', () => {
  class Boom extends Queueable {
    handle() {
      log.push('x')
      throw new Error('boom')
    }
  }
  class Callback extends Queueable {
    constructor(public label: string) {
      super()
    }
    async handle() {
      log.push(`${this.label}${(await this.batch()) ? '' : ' without batch'}`)
    }
  }

  test('are not counted as batch jobs: then and finally run once and the counters stay at zero', async () => {
    container.make(ConfigRepository).set('queue.default', 'sync')
    const batch = await container.run(() => bus.batch([new Step('a')]).then(new Callback('then')).finally(new Callback('finally')).dispatch())
    expect(log).toEqual(['a', 'then', 'finally'])
    expect((await bus.findBatch(batch.id))!).toMatchObject({ totalJobs: 1, pendingJobs: 0, failedJobs: 0 })
  })

  test('with allowed failures, catch and finally run once and then never does', async () => {
    container.make(ConfigRepository).set('queue.default', 'sync')
    const pending = container.run(() =>
      bus
        .batch([new Boom(), new Step('b')])
        .allowFailures()
        .then(new Callback('then'))
        .catch(new Callback('catch'))
        .finally(new Callback('finally'))
        .dispatch(),
    )
    await expect(pending).rejects.toThrow('boom')
    expect(log).toEqual(['x', 'catch', 'b', 'finally'])
    const [row] = db.rows('job_batches')
    expect(row).toMatchObject({ total_jobs: 2, pending_jobs: 1, failed_jobs: 1 })
  })

  test('a queued callback that runs on a worker does not touch the counters', async () => {
    const batch = await container.run(() => bus.batch([new Step('a')]).then(new Callback('then')).finally(new Callback('finally')).dispatch())
    await work()
    expect(db.rows('jobs').map((row) => JSON.parse(String(row.payload)).batchCallback)).toEqual([true, true])
    await work()
    await work()
    expect(log).toEqual(['a', 'then', 'finally'])
    expect((await bus.findBatch(batch.id))!).toMatchObject({ totalJobs: 1, pendingJobs: 0, failedJobs: 0 })
  })

  test('a queued callback that fails is not recorded as a failed batch job', async () => {
    const batch = await container.run(() => bus.batch([new Step('a')]).then(new Boom()).dispatch())
    await work()
    const callback = (await manager.connection('database').pop())!
    const error = await container.run(() => (callback as unknown as { fire(): Promise<void> }).fire()).catch((caught: unknown) => caught)
    await container.run(() => callback.fail(error))
    expect(db.rows('failed_jobs')).toHaveLength(1)
    expect((await bus.findBatch(batch.id))!).toMatchObject({ totalJobs: 1, pendingJobs: 0, failedJobs: 0, failedJobIds: [] })
  })
})

describe('the Queueable marker', () => {
  test('Queueable is queued, Dispatchable is not; neither the marker nor unset options reach the payload', () => {
    expect(isQueueable(new SendEmail('x'))).toBe(true)
    expect(isQueueable(new Calculate(1, 2))).toBe(false)
    expect(createPayload(new SendEmail('x'), registry).data).toEqual({ to: 'x' })
    expect(createPayload(new SendEmail('x').onQueue('emails'), registry).data).toEqual({ to: 'x', queue: 'emails' })
  })
})

describe('helpers', () => {
  test('dispatch() and dispatchSync()', async () => {
    expect(await container.run(() => dispatch(new Calculate(1, 1)))).toBe(2)
    await container.run(() => dispatch(new SendEmail('queued')))
    expect(db.rows('jobs')).toHaveLength(1)
    await container.run(() => dispatchSync(new SendEmail('sync')))
    expect(log).toEqual(['calculate', 'email sync'])
  })
})
