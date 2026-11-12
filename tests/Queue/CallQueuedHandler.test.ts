import {
  BatchRepository,
  BusDispatcher,
  CacheManager,
  FailedJobProvider,
  QueueManager,
  type Batch,
  type BatchRepository as BatchRepositoryContract,
  type BusDispatcher as BusDispatcherContract,
  type FailedJobProvider as FailedJobProviderContract,
  type Job,
  type QueueJob,
  type QueuePayload,
} from '@orieljs/contracts'
import type { Container } from '@orieljs/container'
import {
  CallQueuedHandler,
  CHAIN,
  createPayload,
  MissingModelError,
  QUEUE_JOB,
  SyncJob,
  UNIQUE_LOCK,
  WithoutOverlapping,
  type JobContext,
  type QueueJobPayload,
} from '@orieljs/queue'
import type { ClassRegistry } from '@orieljs/support'
import { beforeEach, describe, expect, test } from 'vitest'
import { FakeCache } from './support/FakeCache'
import { makeContainer, User } from './support/fixtures'

const log: string[] = []

class RecordingFailedJobs implements FailedJobProviderContract {
  readonly logged: Array<{ connection: string; queue: string; payload: QueuePayload; error: unknown }> = []
  async log(connection: string, queue: string, payload: QueuePayload, error: unknown): Promise<string> {
    this.logged.push({ connection, queue, payload, error })
    return payload.uuid
  }
  async all() {
    return []
  }
  async find() {
    return undefined
  }
  async forget() {
    return false
  }
  async flush() {}
}

class RecordingQueue {
  readonly pushed: Array<{ connection: string | undefined; payload: QueueJobPayload; queue?: string; delay?: number }> = []
  manager(): QueueManager {
    return {
      connection: (connection?: string) => ({
        pushRaw: async (payload: QueuePayload, queue?: string, delay?: number) => {
          this.pushed.push({ connection, payload: payload as QueueJobPayload, queue, delay })
          return payload.uuid
        },
      }),
    } as unknown as QueueManager
  }
}

let container: Container
let registry: ClassRegistry
let handler: CallQueuedHandler
let context: JobContext
let failedJobs: RecordingFailedJobs

beforeEach(() => {
  log.length = 0
  ;({ container, registry } = makeContainer())
  handler = new CallQueuedHandler(container)
  context = { container, handler, connectionName: 'sync' }
  failedJobs = new RecordingFailedJobs()
  container.instance(FailedJobProvider, failedJobs)
})

const syncJob = (job: Job, payload: Partial<QueueJobPayload> = {}) =>
  new SyncJob(context, { ...createPayload(job, registry), ...payload }, 'default')

let constructed = 0
class SendWelcome {
  constructor(public user: User) {
    constructed++
  }
  queueJob?: QueueJob
  handle() {
    log.push(`welcome ${String(this.user.getKey())}`)
    this.queueJob = (this as unknown as Record<symbol, QueueJob>)[QUEUE_JOB]
  }
  failed(error: unknown) {
    log.push(`failed: ${error instanceof Error ? error.message : String(error)}`)
  }
}

class Step {
  constructor(public name: string) {}
  handle() {
    log.push(this.name)
  }
}

class Releases {
  handle() {
    return (this as unknown as Record<symbol, QueueJob>)[QUEUE_JOB]!.release(5)
  }
}

class FailsItself {
  async handle() {
    await (this as unknown as Record<symbol, QueueJob>)[QUEUE_JOB]!.fail(new Error('gave up'))
  }
}

describe('call()', () => {
  test('restores the job without its constructor, exposes the QueueJob, runs handle() and deletes the job', async () => {
    const user = await User.create({ id: 1 })
    const job = syncJob(new SendWelcome(user))
    constructed = 0
    await job.fire()
    expect(log).toEqual(['welcome 1'])
    expect(constructed).toBe(0)
    expect(job.isDeleted()).toBe(true)
    expect(job.hasFailed()).toBe(false)
  })

  test('runs middleware in order (functions and objects); middleware can skip the job', async () => {
    class WithMiddleware {
      constructor(public skip: boolean) {}
      middleware() {
        return [
          async (job: Job, next: (job: Job) => Promise<unknown>) => {
            log.push('first:before')
            await next(job)
            log.push('first:after')
          },
          {
            handle: (job: Job, next: (job: Job) => Promise<unknown>) => {
              log.push('second')
              return (job as WithMiddleware).skip ? undefined : next(job)
            },
          },
        ]
      }
      handle() {
        log.push('handle')
      }
    }
    await syncJob(new WithMiddleware(false)).fire()
    expect(log).toEqual(['first:before', 'second', 'handle', 'first:after'])
    log.length = 0
    await syncJob(new WithMiddleware(true)).fire()
    expect(log).toEqual(['first:before', 'second', 'first:after'])
  })

  test('a missing model fails the job at once, or deletes it with deleteWhenMissingModels', async () => {
    const user = await User.create({ id: 2 })
    const failing = syncJob(new SendWelcome(user))
    const deleting = syncJob(new SendWelcome(user), { deleteWhenMissingModels: true })
    User.forget(2)

    await failing.fire()
    expect(failing.hasFailed()).toBe(true)
    expect(failedJobs.logged).toHaveLength(1)
    expect(failedJobs.logged[0]!.error).toBeInstanceOf(MissingModelError)
    expect(log).toEqual([]) // handle() and failed() never ran: the job couldn't be restored

    await deleting.fire()
    expect(deleting.isDeleted()).toBe(true)
    expect(deleting.hasFailed()).toBe(false)
    expect(failedJobs.logged).toHaveLength(1)
  })
})

describe('fail()', () => {
  test('deletes the job, calls failed() once and stores it once with the FailedJobProvider', async () => {
    const job = syncJob(new SendWelcome(await User.create({ id: 3 })))
    const error = new Error('boom')
    await job.fail(error)
    await job.fail(error)
    expect(job.isDeleted()).toBe(true)
    expect(job.hasFailed()).toBe(true)
    expect(log).toEqual(['failed: boom'])
    expect(failedJobs.logged).toHaveLength(1)
    expect(failedJobs.logged[0]).toMatchObject({ connection: 'sync', queue: 'default', error })
    expect(failedJobs.logged[0]!.payload.job).toBe('SendWelcome')
  })

  test('fail() inside handle() stops the job from being deleted twice or chained', async () => {
    const queue = new RecordingQueue()
    container.instance(QueueManager, queue.manager())
    const first = Object.assign(new FailsItself(), { [CHAIN]: { jobs: [new Step('next')], catch: [] } })
    const job = syncJob(first)
    await job.fire()
    expect(job.hasFailed()).toBe(true)
    expect(queue.pushed).toEqual([])
    expect(failedJobs.logged).toHaveLength(1)
  })
})

describe('chains', () => {
  test('pushes the next link with the rest of the chain and the chain options', async () => {
    const queue = new RecordingQueue()
    container.instance(QueueManager, queue.manager())
    const second = Object.assign(new Step('two'), { queue: 'custom' })
    const first = Object.assign(new Step('one'), {
      [CHAIN]: { jobs: [second, new Step('three')], connection: 'redis', queue: 'chained', catch: [new Step('catch')] },
    })
    await syncJob(first).fire()

    expect(log).toEqual(['one'])
    expect(queue.pushed).toHaveLength(1)
    const pushed = queue.pushed[0]!
    expect(pushed).toMatchObject({ connection: 'redis', queue: 'custom', delay: 0 })
    expect(pushed.payload.job).toBe('Step')
    expect(pushed.payload.data.name).toBe('two')
    expect(pushed.payload.chain?.map((p) => p.data.name)).toEqual(['three'])
    expect(pushed.payload).toMatchObject({ chainConnection: 'redis', chainQueue: 'chained', attempts: 0 })
    expect(pushed.payload.chainCatch?.[0]?.data.name).toBe('catch')

    await syncJob(new Step('x'), pushed.payload).fire()
    expect(queue.pushed[1]).toMatchObject({ connection: 'redis', queue: 'chained' })
    expect(queue.pushed[1]!.payload.chain).toBeUndefined()
  })

  test('a link with an empty connection or queue falls back to the chain options', async () => {
    const queue = new RecordingQueue()
    container.instance(QueueManager, queue.manager())
    const second = Object.assign(new Step('two'), { connection: '', queue: '' })
    const first = Object.assign(new Step('one'), { [CHAIN]: { jobs: [second], connection: 'redis', queue: 'chained', catch: [] } })
    await syncJob(first).fire()
    expect(queue.pushed).toHaveLength(1)
    expect(queue.pushed[0]).toMatchObject({ connection: 'redis', queue: 'chained' })
  })

  test('an error from the next link does not fail the job that succeeded', async () => {
    container.instance(QueueManager, {
      connection: () => ({
        pushRaw: async () => {
          throw new Error('next link failed')
        },
      }),
    } as unknown as QueueManager)
    const job = syncJob(Object.assign(new Step('one'), { [CHAIN]: { jobs: [new Step('two')], catch: [] } }))
    await expect(job.fire()).rejects.toThrow('next link failed')
    expect(job.isDeleted()).toBe(true)
    await job.fail(new Error('next link failed'))
    expect(job.hasFailed()).toBe(true)
    expect(failedJobs.logged).toEqual([])
  })

  test('a released job does not advance the chain', async () => {
    const queue = new RecordingQueue()
    container.instance(QueueManager, queue.manager())
    const job = syncJob(Object.assign(new Releases(), { [CHAIN]: { jobs: [new Step('next')], catch: [] } }))
    await job.fire()
    expect(job.isReleased()).toBe(true)
    expect(job.isDeleted()).toBe(false)
    expect(queue.pushed).toEqual([])
  })

  test('a failed link dispatches the chain catch jobs through the Bus', async () => {
    const dispatched: Job[] = []
    container.instance(BusDispatcher, { dispatch: async (job: Job) => void dispatched.push(job) } as unknown as BusDispatcherContract)
    const job = syncJob(Object.assign(new Step('one'), { [CHAIN]: { jobs: [new Step('two')], catch: [new Step('catch')] } }))
    await job.fail(new Error('nope'))
    expect(dispatched).toHaveLength(1)
    expect(dispatched[0]).toBeInstanceOf(Step)
    expect((dispatched[0] as Step).name).toBe('catch')
  })

  test("a chain's catch job goes to the chain's connection and queue", async () => {
    const dispatched: Job[] = []
    container.instance(BusDispatcher, { dispatch: async (job: Job) => void dispatched.push(job) } as unknown as BusDispatcherContract)
    const chain = { jobs: [new Step('two')], connection: 'redis', queue: 'chained', catch: [new Step('catch'), Object.assign(new Step('own'), { queue: 'mine' })] }
    await syncJob(Object.assign(new Step('one'), { [CHAIN]: chain })).fail(new Error('nope'))
    expect(dispatched.map((job) => [(job as Step).name, job.connection, job.queue])).toEqual([
      ['catch', 'redis', 'chained'],
      ['own', 'redis', 'mine'],
    ])
  })

  test('without a Bus, catch jobs run inline', async () => {
    const job = syncJob(Object.assign(new Step('one'), { [CHAIN]: { jobs: [], catch: [new Step('inline catch')] } }))
    await job.fail(new Error('nope'))
    expect(log).toEqual(['inline catch'])
  })
})

describe('unique locks', () => {
  let cache: FakeCache
  beforeEach(() => {
    cache = new FakeCache()
    container.instance(CacheManager, cache)
  })
  const locked = (job: Job, untilProcessing = false, store?: string) => {
    const target = store === undefined ? cache : cache.store(store)
    void target.lock('oriel_unique_job:Step:1').get()
    return Object.assign(job, { [UNIQUE_LOCK]: { key: 'oriel_unique_job:Step:1', store, untilProcessing } })
  }

  test('released after success', async () => {
    await syncJob(locked(new Step('one'))).fire()
    expect(cache.locks.size).toBe(0)
  })

  test('kept while the job is released for a retry', async () => {
    await syncJob(locked(new Releases())).fire()
    expect(cache.locks.size).toBe(1)
  })

  test('released on failure, from the named store', async () => {
    const job = syncJob(locked(new Step('one'), false, 'redis'))
    expect((cache.store('redis') as FakeCache).locks.size).toBe(1)
    await job.fail(new Error('x'))
    expect((cache.store('redis') as FakeCache).locks.size).toBe(0)
  })

  test('released once when handle() calls fail(): a lock taken again by failed() is kept', async () => {
    class FailsAndRetakes {
      async handle() {
        await (this as unknown as Record<symbol, QueueJob>)[QUEUE_JOB]!.fail(new Error('giving up'))
      }
      async failed() {
        await cache.lock('oriel_unique_job:Step:1').get() // e.g. the same unique job dispatched again
      }
    }
    const job = syncJob(locked(new FailsAndRetakes()))
    await job.fire()
    expect(job.hasFailed()).toBe(true)
    expect(cache.locks.has('oriel_unique_job:Step:1')).toBe(true)
  })

  test('released before handle() with uniqueUntilProcessing', async () => {
    class Peek {
      handle() {
        log.push(`locks during handle: ${cache.locks.size}`)
      }
    }
    await syncJob(locked(new Peek(), true)).fire()
    expect(log).toEqual(['locks during handle: 0'])
  })
})

describe('batches', () => {
  test('records success and failure with the BatchRepository', async () => {
    const calls: string[] = []
    const repository: BatchRepositoryContract = {
      store: async () => ({}) as Batch,
      find: async () => undefined,
      incrementTotalJobs: async () => {},
      recordSuccessfulJob: async (id, uuid) => void calls.push(`success ${id} ${uuid}`),
      recordFailedJob: async (id, uuid, error) => void calls.push(`failed ${id} ${uuid} ${(error as Error).message}`),
      markAsFinished: async () => {},
      cancel: async () => {},
      delete: async () => {},
    }
    container.instance(BatchRepository, repository)
    const ok = syncJob(Object.assign(new Step('a'), { batchId: 'b1' }))
    const bad = syncJob(Object.assign(new Step('b'), { batchId: 'b1' }))
    await ok.fire()
    await bad.fail(new Error('bad'))
    expect(calls).toEqual([`success b1 ${ok.uuid()}`, `failed b1 ${bad.uuid()} bad`])
  })
})

describe('WithoutOverlapping', () => {
  class Report {
    constructor(public id: number) {}
    middleware() {
      return [new WithoutOverlapping(this.id).releaseAfterSeconds(10)]
    }
    handle() {
      log.push(`report ${this.id}`)
    }
  }

  class ReportDropped {
    constructor(public id: number) {}
    middleware() {
      return [new WithoutOverlapping(this.id).dontRelease()]
    }
    handle() {
      log.push(`report ${this.id}`)
    }
  }

  test('runs the job under a lock and releases it afterwards', async () => {
    const cache = new FakeCache()
    container.instance(CacheManager, cache)
    await container.run(() => syncJob(new Report(1)).fire())
    expect(log).toEqual(['report 1'])
    expect(cache.locks.size).toBe(0)
  })

  test('releases the job when the lock is taken, or drops it after dontRelease()', async () => {
    const cache = new FakeCache()
    container.instance(CacheManager, cache)
    await cache.lock('oriel-queue-overlap:Report:1').get()
    const job = syncJob(new Report(1))
    await container.run(() => job.fire())
    expect(log).toEqual([])
    expect(job.isReleased()).toBe(true)

    await cache.lock('oriel-queue-overlap:ReportDropped:1').get()
    const dropped = syncJob(new ReportDropped(1))
    await container.run(() => dropped.fire())
    expect(log).toEqual([])
    expect(dropped.isReleased()).toBe(false)
    expect(dropped.isDeleted()).toBe(true)

    const middleware = new WithoutOverlapping(1).dontRelease()
    expect(middleware.getLockKey(new Report(1))).toBe('oriel-queue-overlap:Report:1')
    expect(new WithoutOverlapping('k').shared().getLockKey(new Report(1))).toBe('oriel-queue-overlap:k')
  })
})
