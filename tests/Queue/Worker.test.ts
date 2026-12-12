import { HttpResponse } from '@orieljs/support'
import {
  BusDispatcher,
  CacheManager,
  ConfigRepository,
  DatabaseManager,
  ExceptionHandler,
  FailedJobProvider,
  QueueManager as QueueManagerToken,
  token,
  type QueueJob,
} from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import { inject, type Container } from '@orieljs/container'
import {
  DatabaseFailedJobProvider,
  defaultWorkerOptions,
  MaxAttemptsExceededError,
  QUEUE_JOB,
  QueueManager,
  RESTART_CACHE_KEY,
  TimeoutExceededError,
  Worker,
  type WorkerOptions,
} from '@orieljs/queue'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { FakeCache } from './support/FakeCache'
import { FakeDatabaseManager } from './support/FakeDatabase'
import { makeContainer } from './support/fixtures'

const log: string[] = []
let container: Container
let db: FakeDatabaseManager
let manager: QueueManager
let now: number
let events: string[]
let worker: Worker

const options = (overrides: Partial<WorkerOptions> = {}): WorkerOptions => ({
  ...defaultWorkerOptions(),
  sleep: 0,
  memory: 0,
  stopWhenEmpty: true,
  ...overrides,
})

const travel = (seconds: number) => {
  now += seconds * 1000
}

beforeEach(() => {
  log.length = 0
  events = []
  now = Date.UTC(2026, 8, 25, 10, 0, 0)
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  ;({ container } = makeContainer())
  db = new FakeDatabaseManager()
  container.instance(DatabaseManager, db)
  container.instance(
    ConfigRepository,
    new Repository({ queue: { default: 'database', connections: { database: { driver: 'database', queue: 'default', retry_after: 90 } } } }),
  )
  container.instance(FailedJobProvider, new DatabaseFailedJobProvider(() => db.connection()))
  manager = new QueueManager(container)
  container.instance(QueueManagerToken, manager)
  worker = new Worker(manager, container, {
    processing: (job) => events.push(`processing ${job.payload().displayName}`),
    processed: (job) => events.push(`processed ${job.payload().displayName}`),
    failed: (job, error) => events.push(`failed ${job.payload().displayName}: ${(error as Error).message}`),
    exception: (error) => events.push(`exception ${(error as Error).message}`),
  })
})
afterEach(() => {
  vi.restoreAllMocks()
})

class Greet {
  constructor(public name: string) {}
  handle() {
    log.push(`hello ${this.name}`)
  }
}

let failedCalls = 0
class AlwaysFails {
  tries = 3
  backoff = [0, 5]
  handle() {
    log.push('attempt')
    throw new Error('always')
  }
  failed() {
    failedCalls++
  }
}

describe('processing', () => {
  test('processes queued jobs until the queue is empty, each in its own container scope', async () => {
    const Counter = token<{ id: number }>('Test.Counter')
    let next = 0
    container.scoped(Counter, () => ({ id: ++next }))
    class UsesScope {
      handle() {
        log.push(`scope ${inject(Counter).id}`)
      }
    }
    await manager.push(new Greet('Ada'))
    await manager.push(new UsesScope())
    await manager.push(new UsesScope())
    expect(await worker.daemon('database', 'default', options())).toBe(Worker.EXIT_SUCCESS)
    expect(log).toEqual(['hello Ada', 'scope 1', 'scope 2'])
    expect(events).toEqual(['processing Greet', 'processed Greet', 'processing UsesScope', 'processed UsesScope', 'processing UsesScope', 'processed UsesScope'])
    expect(await manager.size()).toBe(0)
  })

  test('takes jobs from a priority list of queues', async () => {
    await manager.push(new Greet('low'), 'low')
    await manager.push(new Greet('high'), 'high')
    await worker.daemon('database', 'high,low', options())
    expect(log).toEqual(['hello high', 'hello low'])
  })

  test('--once runs a single job', async () => {
    await manager.push(new Greet('one'))
    await manager.push(new Greet('two'))
    await worker.runNextJob('database', 'default', options())
    expect(log).toEqual(['hello one'])
  })
})

describe('tries and backoff', () => {
  test('a failing job runs `tries` times with its backoff, then fails once and is stored once', async () => {
    failedCalls = 0
    await manager.push(new AlwaysFails())
    await worker.daemon('database', 'default', options())
    expect(log).toEqual(['attempt', 'attempt']) // released after attempt 1 (0s), then after attempt 2 (5s)
    expect(db.rows('jobs')[0]).toMatchObject({ attempts: 2, available_at: now / 1000 + 5 })

    travel(5)
    await worker.daemon('database', 'default', options())
    expect(log).toEqual(['attempt', 'attempt', 'attempt'])
    expect(failedCalls).toBe(1)
    expect(db.rows('jobs')).toEqual([])
    expect(db.rows('failed_jobs')).toHaveLength(1)
    expect(events.filter((event) => event.startsWith('failed'))).toEqual(['failed AlwaysFails: always'])
    expect(events.filter((event) => event.startsWith('exception'))).toHaveLength(3)
  })

  test('the worker\'s --tries and --backoff apply when the job sets none', async () => {
    class Flaky {
      handle() {
        throw new Error('flaky')
      }
    }
    await manager.push(new Flaky())
    await worker.daemon('database', 'default', options({ maxTries: 2, backoff: '7' }))
    expect(db.rows('jobs')[0]).toMatchObject({ attempts: 1, available_at: now / 1000 + 7 })
    travel(7)
    await worker.daemon('database', 'default', options({ maxTries: 2, backoff: '7' }))
    expect(db.rows('failed_jobs')).toHaveLength(1)
  })

  test('a job popped with more attempts than allowed fails without running', async () => {
    await manager.push(new Greet('crashed'))
    db.rows('jobs')[0]!.attempts = 1 // a previous worker died while running it
    await worker.daemon('database', 'default', options())
    expect(log).toEqual([])
    expect(events).toContain('failed Greet: Greet has been attempted too many times.')
    const [failed] = db.rows('failed_jobs')
    expect(String(failed!.exception)).toContain(MaxAttemptsExceededError.name)
  })

  test('retryUntil() replaces tries: retried while in the future, failed once it has passed', async () => {
    const until = now + 60_000
    class Deadline {
      backoff = 10
      retryUntil() {
        return new Date(until)
      }
      handle() {
        log.push('try')
        throw new Error('not yet')
      }
    }
    await manager.push(new Deadline())
    await worker.daemon('database', 'default', options({ maxTries: 1 }))
    travel(10)
    await worker.daemon('database', 'default', options({ maxTries: 1 }))
    expect(log).toEqual(['try', 'try'])
    expect(db.rows('failed_jobs')).toHaveLength(0)
    travel(51)
    await worker.daemon('database', 'default', options({ maxTries: 1 }))
    expect(db.rows('failed_jobs')).toHaveLength(1)
  })

  test('tries = 0 means unlimited', async () => {
    class Forever {
      tries = 0
      backoff = 1
      handle() {
        throw new Error('again')
      }
    }
    await manager.push(new Forever())
    for (let i = 0; i < 5; i++) {
      await worker.daemon('database', 'default', options())
      travel(1)
    }
    expect(db.rows('jobs')[0]!.attempts).toBe(5)
    expect(db.rows('failed_jobs')).toHaveLength(0)
  })
})

describe('timeouts', () => {
  test('a job over its timeout counts as a failed attempt, stays reserved, and stops the worker with exit 1', async () => {
    class Slow {
      timeout = 0.05
      tries = 2
      handle() {
        return new Promise(() => {}) // never settles
      }
    }
    await manager.push(new Slow())
    await manager.push(new Greet('after'))
    expect(await worker.daemon('database', 'default', options())).toBe(Worker.EXIT_ERROR)
    expect(log).toEqual([])
    expect(events).toContain('exception Slow has timed out.')
    expect(db.rows('jobs')[0]).toMatchObject({ attempts: 1, reserved_at: now / 1000 })
    expect(db.rows('failed_jobs')).toHaveLength(0)
  })

  test('--once returns exit 1 after a timeout, 0 otherwise', async () => {
    class Slow {
      timeout = 0.05
      tries = 2
      handle() {
        return new Promise(() => {}) // never settles
      }
    }
    await manager.push(new Slow())
    expect(await worker.runNextJob('database', 'default', options())).toBe(Worker.EXIT_ERROR)
    const fresh = new Worker(manager, container)
    await manager.push(new Greet('fine'))
    expect(await fresh.runNextJob('database', 'default', options())).toBe(Worker.EXIT_SUCCESS)
  })

  test('failOnTimeout fails the job at once', async () => {
    class Slow {
      timeout = 0.05
      tries = 5
      failOnTimeout = true
      handle() {
        return new Promise(() => {})
      }
    }
    await manager.push(new Slow())
    await worker.daemon('database', 'default', options())
    const [failed] = db.rows('failed_jobs')
    expect(String(failed!.exception)).toContain(TimeoutExceededError.name)
  })
})

describe('stopping', () => {
  test('--max-jobs and --max-time', async () => {
    for (const name of ['a', 'b', 'c']) await manager.push(new Greet(name))
    expect(await worker.daemon('database', 'default', options({ maxJobs: 2, stopWhenEmpty: false }))).toBe(0)
    expect(log).toEqual(['hello a', 'hello b'])

    class TimeTraveller {
      handle() {
        travel(10)
        log.push('travelled')
      }
    }
    await manager.push(new TimeTraveller())
    await manager.push(new TimeTraveller())
    expect(await worker.daemon('database', 'default', options({ maxTime: 10, stopWhenEmpty: false }))).toBe(0)
    expect(log.filter((line) => line === 'travelled')).toHaveLength(1)
  })

  test('queue:restart (a new cache timestamp) stops the worker after the current job', async () => {
    const cache = new FakeCache()
    container.instance(CacheManager, cache)
    class Restarter {
      async handle() {
        await cache.forever(RESTART_CACHE_KEY, Date.now())
        log.push('restart broadcast')
      }
    }
    await manager.push(new Restarter())
    await manager.push(new Greet('never'))
    expect(await worker.daemon('database', 'default', options({ stopWhenEmpty: false }))).toBe(0)
    expect(log).toEqual(['restart broadcast'])
  })

  test('a cache outage during the restart check is reported once and the worker keeps working', async () => {
    const cache = new FakeCache()
    container.instance(CacheManager, cache)
    const reported: unknown[] = []
    container.instance(ExceptionHandler, { report: async (error: unknown) => void reported.push(error), shouldReport: () => true, render: async () => new HttpResponse() })
    const get = vi.spyOn(cache, 'get')
    get.mockRejectedValue(new Error('cache down'))
    for (const name of ['one', 'two', 'three']) await manager.push(new Greet(name))
    expect(await worker.daemon('database', 'default', options())).toBe(0)
    expect(log).toEqual(['hello one', 'hello two', 'hello three'])
    expect(reported.map((error) => (error as Error).message)).toEqual(['cache down'])
    expect(events).toContain('exception cache down')
  })

  test('once the cache is back, its first value is the baseline, and a later queue:restart still stops the worker', async () => {
    const cache = new FakeCache()
    container.instance(CacheManager, cache)
    await cache.forever(RESTART_CACHE_KEY, 1000) // an old broadcast, from before this worker started
    const get = vi.spyOn(cache, 'get')
    get.mockRejectedValueOnce(new Error('cache down')) // the read when the worker starts
    class Restarter {
      async handle() {
        await cache.forever(RESTART_CACHE_KEY, Date.now())
        log.push('restart broadcast')
      }
    }
    await manager.push(new Greet('one'))
    await manager.push(new Greet('two'))
    await manager.push(new Restarter())
    await manager.push(new Greet('never'))
    expect(await worker.daemon('database', 'default', options({ stopWhenEmpty: false }))).toBe(0)
    expect(log).toEqual(['hello one', 'hello two', 'restart broadcast'])
  })

  test('SIGTERM finishes the current job, then exits 0', async () => {
    class Signals {
      handle() {
        process.emit('SIGTERM', 'SIGTERM')
        log.push('finished anyway')
      }
    }
    await manager.push(new Signals())
    await manager.push(new Greet('never'))
    expect(await worker.daemon('database', 'default', options({ stopWhenEmpty: false, sleep: 60 }))).toBe(0)
    expect(log).toEqual(['finished anyway'])
    expect(process.listenerCount('SIGTERM')).toBe(0)
  })

  test('stop() interrupts the idle sleep', async () => {
    const running = worker.daemon('database', 'default', options({ stopWhenEmpty: false, sleep: 60 }))
    setTimeout(() => worker.stop(), 20)
    expect(await running).toBe(0)
  })

  test('the memory limit stops the worker with exit 12', async () => {
    await manager.push(new Greet('x'))
    expect(await worker.daemon('database', 'default', options({ memory: 1, stopWhenEmpty: false }))).toBe(Worker.EXIT_MEMORY_LIMIT)
  })
})

describe('errors and hooks', () => {
  test('job errors are reported to the ExceptionHandler and never crash the worker', async () => {
    const reported: unknown[] = []
    container.instance(ExceptionHandler, { report: async (error: unknown) => void reported.push(error), shouldReport: () => true, render: async () => new HttpResponse() })
    class Boom {
      handle() {
        throw new Error('boom')
      }
    }
    await manager.push(new Boom())
    await manager.push(new Greet('survivor'))
    expect(await worker.daemon('database', 'default', options())).toBe(0)
    expect(reported).toHaveLength(1)
    expect(log).toEqual(['hello survivor'])
  })

  test('errors while popping are reported and the loop keeps going', async () => {
    let calls = 0
    const broken = {
      pop: async () => {
        if (calls++ === 0) throw new Error('db down')
        brokenWorker.stop()
        return undefined
      },
    }
    const brokenManager = { connection: () => broken } as unknown as QueueManager
    const brokenWorker = new Worker(brokenManager, container, { exception: (error) => events.push((error as Error).message) })
    brokenWorker.sleep = async () => {}
    expect(await brokenWorker.daemon('database', 'default', options({ stopWhenEmpty: false }))).toBe(0)
    expect(events).toEqual(['db down'])
    expect(calls).toBe(2)
  })

  test('a failed() hook that throws is reported and the worker keeps going', async () => {
    const reported: unknown[] = []
    container.instance(ExceptionHandler, { report: async (error: unknown) => void reported.push(error), shouldReport: () => true, render: async () => new HttpResponse() })
    class BadHook {
      handle() {
        throw new Error('boom')
      }
      failed() {
        throw new Error('hook broke')
      }
    }
    await manager.push(new BadHook())
    await manager.push(new Greet('survivor'))
    expect(await worker.daemon('database', 'default', options())).toBe(Worker.EXIT_SUCCESS)
    expect(log).toEqual(['hello survivor'])
    expect(reported.map((error) => (error as Error).message)).toContain('hook broke')
  })

  test('a failed-job provider that throws is reported and the worker keeps going', async () => {
    const reported: unknown[] = []
    container.instance(ExceptionHandler, { report: async (error: unknown) => void reported.push(error), shouldReport: () => true, render: async () => new HttpResponse() })
    container.instance(FailedJobProvider, {
      log: async () => {
        throw new Error('db down')
      },
    } as never)
    class Boom {
      handle() {
        throw new Error('boom')
      }
    }
    await manager.push(new Boom())
    await manager.push(new Greet('survivor'))
    expect(await worker.daemon('database', 'default', options())).toBe(Worker.EXIT_SUCCESS)
    expect(log).toEqual(['hello survivor'])
    expect(reported.map((error) => (error as Error).message)).toContain('db down')

    await manager.push(new Boom())
    await expect(worker.runNextJob('database', 'default', options())).resolves.toBe(Worker.EXIT_SUCCESS)
    expect(reported.map((error) => (error as Error).message).filter((message) => message === 'db down')).toHaveLength(2)
  })

  test('jobs can release themselves; after-response jobs are flushed after each job', async () => {
    let flushed = 0
    container.instance(BusDispatcher, { flushAfterResponse: async () => void flushed++ } as never)
    class SelfRelease {
      async handle() {
        await (this as unknown as Record<symbol, QueueJob>)[QUEUE_JOB]!.release(30)
      }
    }
    await manager.push(new SelfRelease())
    await worker.daemon('database', 'default', options())
    expect(db.rows('jobs')[0]).toMatchObject({ attempts: 1, reserved_at: null, available_at: now / 1000 + 30 })
    expect(flushed).toBe(1)
  })
})

describe('unhandled rejections', () => {
  test('an unhandled rejection while a job is running fails it, reports it, and the worker keeps processing', async () => {
    const startingListeners = process.listenerCount('unhandledRejection')
    const reported: unknown[] = []
    container.instance(ExceptionHandler, {
      report: async (error: unknown) => void reported.push(error),
      shouldReport: () => true,
      render: async () => new HttpResponse(),
    })
    class Rejects {
      handle() {
        // A real floating promise would trip vitest's own unhandled-rejection tracking; emit the event directly.
        process.emit('unhandledRejection', new Error('leaked'), Promise.resolve())
      }
    }
    await manager.push(new Rejects())
    await manager.push(new Greet('after-rejection'))
    expect(await worker.daemon('database', 'default', options())).toBe(Worker.EXIT_SUCCESS)
    expect(log).toEqual(['hello after-rejection'])
    expect(reported).toEqual([expect.any(Error)])
    expect(events).toContain('failed Rejects: leaked')
    expect(events).not.toContain('processed Rejects')
    expect(db.rows('failed_jobs')).toHaveLength(1)
    expect(process.listenerCount('unhandledRejection')).toBe(startingListeners)
  })

  test('runNextJob also guards against a leaked unhandled rejection', async () => {
    const startingListeners = process.listenerCount('unhandledRejection')
    class Rejects {
      handle() {
        process.emit('unhandledRejection', new Error('leaked once'), Promise.resolve())
      }
    }
    await manager.push(new Rejects())
    await worker.runNextJob('database', 'default', options())
    expect(events).toContain('failed Rejects: leaked once')
    expect(db.rows('failed_jobs')).toHaveLength(1)
    expect(process.listenerCount('unhandledRejection')).toBe(startingListeners)
  })
})

describe('maintenance mode', () => {
  const slept: number[] = []
  const pausing = (isDown: () => boolean | Promise<boolean>) => {
    const paused = new Worker(manager, container, { exception: (error) => events.push(`exception ${(error as Error).message}`) }, isDown)
    slept.length = 0
    vi.spyOn(paused, 'sleep').mockImplementation(async (seconds) => void slept.push(seconds))
    return paused
  }

  test('while the app is down the daemon takes no job: it sleeps --sleep, checks again, and works once the app is up', async () => {
    let checks = 0
    const paused = pausing(() => ++checks <= 2)
    await manager.push(new Greet('after up'))
    expect(await paused.daemon('database', 'default', options({ sleep: 3, stopWhenEmpty: false, maxJobs: 1 }))).toBe(0)
    expect([slept, log]).toEqual([[3, 3], ['hello after up']])
  })

  test('with --sleep=0 a paused daemon sleeps one second, and --stop-when-empty ends it', async () => {
    const paused = pausing(() => true)
    await manager.push(new Greet('waits'))
    expect(await paused.daemon('database', 'default', options({ sleep: 0, stopWhenEmpty: true }))).toBe(0)
    expect([slept, log, await manager.size()]).toEqual([[1], [], 1])
  })

  test('--force works while the app is down, without reading maintenance mode', async () => {
    let reads = 0
    const forced = pausing(() => (reads++, true))
    await manager.push(new Greet('forced'))
    await forced.daemon('database', 'default', options({ force: true }))
    expect([log, reads]).toEqual([['hello forced'], 0])
  })

  test('--once while the app is down sleeps --sleep and returns 0 without a job; with --force it runs it', async () => {
    const paused = pausing(() => true)
    await manager.push(new Greet('once'))
    expect(await paused.runNextJob('database', 'default', options({ sleep: 3 }))).toBe(0)
    expect([slept, log, await manager.size()]).toEqual([[3], [], 1])
    await paused.runNextJob('database', 'default', options({ force: true }))
    expect(log).toEqual(['hello once'])
  })

  // Review Focus 4.
  test('maintenance mode is read once per loop', async () => {
    let reads = 0
    const counted = pausing(() => (reads++, false))
    for (const name of ['a', 'b', 'c']) await manager.push(new Greet(name))
    await counted.daemon('database', 'default', options())
    expect(reads).toBe(4)
  })

  // Review Focus 3.
  test('a maintenance read that fails is reported once and counts as down; the worker goes on once it reads again', async () => {
    const reported: unknown[] = []
    container.instance(ExceptionHandler, {
      report: async (error: unknown) => void reported.push(error),
      shouldReport: () => true,
      render: async () => new HttpResponse(),
    })
    let calls = 0
    const flaky = pausing(() => {
      if (++calls <= 2) throw new Error('maintenance store down')
      return false
    })
    await manager.push(new Greet('later'))
    expect(await flaky.daemon('database', 'default', options({ sleep: 3, stopWhenEmpty: false, maxJobs: 1 }))).toBe(0)
    expect([slept, log]).toEqual([[3, 3], ['hello later']])
    expect(reported.map((error) => (error as Error).message)).toEqual(['maintenance store down'])
  })
})
