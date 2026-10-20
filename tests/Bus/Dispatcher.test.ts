import {
  BatchRepository,
  BusDispatcher,
  CacheManager,
  ConfigRepository,
  DatabaseManager,
  FailedJobProvider,
  QueueManager as QueueManagerToken,
} from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import type { Container } from '@orieljs/container'
import {
  BatchingUnavailableError,
  Dispatcher,
  isQueueable,
  isUnique,
  QueueUnavailableError,
  SHOULD_QUEUE,
  UNIQUE,
  UniqueJobsNeedCacheError,
  UniqueLock,
  type UniqueSpec,
} from '@orieljs/bus'
import { DatabaseBatchRepository, DatabaseFailedJobProvider, QueueManager } from '@orieljs/queue'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { FakeCache } from '../Queue/support/FakeCache'
import { FakeDatabaseManager } from '../Queue/support/FakeDatabase'
import { makeContainer } from '../Queue/support/fixtures'

const log: string[] = []
let container: Container
let db: FakeDatabaseManager
let cache: FakeCache
let manager: QueueManager
let bus: Dispatcher
let now: number

class Plain {
  constructor(public name: string) {}
  handle() {
    log.push(`plain ${this.name}`)
    return `result ${this.name}`
  }
}

class Queued {
  queue?: string
  connection?: string
  delay?: number
  constructor(public name: string) {}
  handle() {
    log.push(`queued ${this.name}`)
  }
}
;(Queued.prototype as unknown as Record<symbol, boolean>)[SHOULD_QUEUE] = true

class Fails {
  constructor(public name: string) {}
  tries = 1
  handle() {
    log.push(`fails ${this.name}`)
    throw new Error(`${this.name} failed`)
  }
}

class Label {
  constructor(public label: string) {}
  batchId?: string
  handle() {
    log.push(this.label)
  }
}

beforeEach(() => {
  log.length = 0
  now = Date.UTC(2026, 8, 25, 10, 0, 0)
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  ;({ container } = makeContainer())
  db = new FakeDatabaseManager()
  cache = new FakeCache()
  container.instance(DatabaseManager, db)
  container.instance(CacheManager, cache)
  container.instance(
    ConfigRepository,
    new Repository({ queue: { default: 'sync', connections: { sync: { driver: 'sync' }, database: { driver: 'database', queue: 'default' } } } }),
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

describe('isQueueable() and isUnique()', () => {
  test('plain jobs run now; the marker, queue options or uniqueId()/retryUntil() queue them', () => {
    expect(isQueueable(new Plain('x'))).toBe(false)
    expect(isQueueable(Object.assign(new Plain('x'), { queue: undefined }))).toBe(false)
    expect(isQueueable(new Queued('x'))).toBe(true)
    for (const option of ['connection', 'queue', 'delay', 'tries', 'backoff', 'timeout']) {
      expect(isQueueable(Object.assign(new Plain('x'), { [option]: 1 }))).toBe(true)
    }
    expect(isQueueable({ handle() {}, uniqueId: () => '1' })).toBe(true)
    expect(isQueueable({ handle() {}, retryUntil: () => new Date() })).toBe(true)
    expect(isQueueable(null)).toBe(false)
  })

  test('unique jobs define uniqueId(), uniqueFor, uniqueUntilProcessing or uniqueVia()', () => {
    expect(isUnique(new Queued('x'))).toBe(false)
    expect(isUnique({ handle() {}, uniqueId: () => 1 })).toBe(true)
    expect(isUnique({ handle() {}, uniqueFor: 60 })).toBe(true)
    expect(isUnique({ handle() {}, uniqueUntilProcessing: true })).toBe(true)
    expect(isUnique({ handle() {}, uniqueVia: () => 'redis' })).toBe(true)
  })
})

describe('dispatch()', () => {
  test('a plain job runs now, unserialized, and returns handle()\'s result', async () => {
    const job = Object.assign(new Plain('now'), { callback: () => 'functions are fine here' })
    expect(await bus.dispatch(job)).toBe('result now')
    expect(log).toEqual(['plain now'])
  })

  test('a queueable job is pushed on its connection and queue, with its delay', async () => {
    const job = Object.assign(new Queued('later'), { connection: 'database', queue: 'emails', delay: 30 })
    expect(await bus.dispatch(job)).toBe('1')
    expect(log).toEqual([])
    expect(db.rows('jobs')[0]).toMatchObject({ queue: 'emails', available_at: now / 1000 + 30 })
  })

  test('a Date delay counts from now', async () => {
    await bus.dispatch(Object.assign(new Queued('date'), { connection: 'database', delay: new Date(now + 90_000) as unknown as number }))
    expect(db.rows('jobs')[0]!.available_at).toBe(now / 1000 + 90)
  })

  test('without a QueueManager, queueable jobs throw', async () => {
    const { container: bare } = makeContainer()
    await expect(new Dispatcher(bare).dispatch(new Queued('x'))).rejects.toThrow(QueueUnavailableError)
  })
})

describe('dispatchSync()', () => {
  test('runs a queueable job on the sync connection, through a payload', async () => {
    await bus.dispatchSync(Object.assign(new Queued('sync'), { connection: 'database' }))
    expect(log).toEqual(['queued sync'])
    expect(db.rows('jobs')).toEqual([])
  })

  test('a failing sync job is stored as failed and rethrown', async () => {
    await expect(bus.dispatchSync(new Fails('boom'))).rejects.toThrow('boom failed')
    expect(db.rows('failed_jobs')).toHaveLength(1)
  })
})

describe('unique jobs', () => {
  class Unique {
    connection = 'database'
    uniqueFor = 60
    constructor(public productId: number) {}
    uniqueId() {
      return String(this.productId)
    }
    handle() {
      log.push(`unique ${this.productId}`)
    }
  }

  test('a second dispatch is dropped while the first is pending; the lock goes when the job is done', async () => {
    expect(UniqueLock.key(new Unique(7))).toBe('oriel_unique_job:Unique:7')
    expect(await bus.dispatch(new Unique(7))).toBe('1')
    expect(await bus.dispatch(new Unique(7))).toBeUndefined()
    expect(await bus.dispatch(new Unique(8))).toBe('2')
    expect(db.rows('jobs')).toHaveLength(2)

    await (await manager.connection('database').pop())!.delete() // simulate the worker without running it
    const job = (await manager.connection('database').pop())!
    await (job as unknown as { fire(): Promise<void> }).fire()
    expect(log).toEqual(['unique 8'])
    expect(await bus.dispatch(new Unique(8))).toBe('3')
    expect(await bus.dispatch(new Unique(7))).toBeUndefined() // still locked: job 7 was deleted, not processed
  })

  test('without uniqueFor (or with 0) the lock lasts until the job is done; uniqueFor expires it', async () => {
    class Lasting {
      connection = 'database'
      uniqueFor?: number
      constructor(public id: string) {}
      uniqueId() {
        return this.id
      }
      handle() {}
    }
    const lasting = (id: string, uniqueFor?: number) => Object.assign(new Lasting(id), uniqueFor === undefined ? {} : { uniqueFor })
    expect(await bus.dispatch(lasting('none'))).toBe('1')
    expect(await bus.dispatch(lasting('zero', 0))).toBe('2')
    expect(await bus.dispatch(lasting('brief', 1))).toBe('3')
    now += 86_400_000
    expect(await bus.dispatch(lasting('none'))).toBeUndefined()
    expect(await bus.dispatch(lasting('zero', 0))).toBeUndefined()
    expect(await bus.dispatch(lasting('brief', 1))).toBe('4')
  })

  test('uniqueVia() picks the cache store; a failed push releases the lock', async () => {
    class ViaRedis extends Unique {
      uniqueVia() {
        return 'redis'
      }
      broken?: unknown
    }
    await bus.dispatch(new ViaRedis(1))
    expect((cache.store('redis') as FakeCache).locks.has('oriel_unique_job:ViaRedis:1')).toBe(true)
    expect(cache.locks.size).toBe(0)

    const unserializable = Object.assign(new ViaRedis(2), { broken: () => 1 })
    await expect(bus.dispatch(unserializable)).rejects.toThrow(/function can't be queued/)
    expect((cache.store('redis') as FakeCache).locks.has('oriel_unique_job:ViaRedis:2')).toBe(false)
  })

  test('an unknown connection rejects and releases the lock', async () => {
    const lasting = (connection: string) => Object.assign(new Unique(9), { connection, uniqueFor: undefined })
    await expect(bus.dispatch(lasting('missing'))).rejects.toThrow(/missing/)
    expect(cache.locks.has('oriel_unique_job:Unique:9')).toBe(false)
    expect(await bus.dispatch(lasting('database'))).toBe('1')
  })

  test('without a cache, unique jobs throw', async () => {
    const { container: bare } = makeContainer()
    bare.instance(QueueManagerToken, manager)
    await expect(new Dispatcher(bare).dispatch(new Unique(1))).rejects.toThrow(UniqueJobsNeedCacheError)
  })
})

describe('a wrapper job carries the uniqueness of the class it wraps (queued mail, notifications, listeners)', () => {
  /** What Mail, Notifications and Events build: a job with no unique members of its own. */
  class Wrapper {
    connection = 'database'
    constructor(public label: string) {}
    handle() {
      log.push(this.label)
    }
  }
  const wrapped = (label: string, spec: UniqueSpec) => {
    const job = new Wrapper(label)
    ;(job as unknown as Record<symbol, unknown>)[Symbol.for('oriel:bus.unique')] = spec
    return job
  }

  test('the shared Symbol.for key, read by isUnique() and the lock key, which names the wrapped class', () => {
    expect(UNIQUE).toBe(Symbol.for('oriel:bus.unique'))
    expect(isUnique(new Wrapper('plain'))).toBe(false)
    expect(isUnique(wrapped('mail', { name: 'OrderShipped', id: '7' }))).toBe(true)
    expect(UniqueLock.key(wrapped('mail', { name: 'OrderShipped', id: '7' }))).toBe('oriel_unique_job:OrderShipped:7')
  })

  test('a second dispatch with the same spec is dropped while the first is pending; another id is queued', async () => {
    expect(await bus.dispatch(wrapped('first', { name: 'OrderShipped', id: '7' }))).toBe('1')
    expect(await bus.dispatch(wrapped('again', { name: 'OrderShipped', id: '7' }))).toBeUndefined()
    expect(await bus.dispatch(wrapped('other', { name: 'OrderShipped', id: '8' }))).toBe('2')
    expect(await bus.dispatch(wrapped('other class', { name: 'InvoicePaid', id: '7' }))).toBe('3')
    expect(db.rows('jobs')).toHaveLength(3)
  })

  test('the spec never reaches the payload; the lock does, and the worker releases it once the job ran', async () => {
    await bus.dispatch(wrapped('first', { name: 'OrderShipped', id: '7', untilProcessing: true }))
    const payload = JSON.parse(String(db.rows('jobs')[0]!.payload)) as { data: Record<string, unknown>; uniqueLock: unknown }
    expect(payload.data).toEqual({ connection: 'database', label: 'first' })
    expect(payload.uniqueLock).toEqual({ key: 'oriel_unique_job:OrderShipped:7', untilProcessing: true })
    await ((await manager.connection('database').pop()) as unknown as { fire(): Promise<void> }).fire()
    expect(log).toEqual(['first'])
    expect(await bus.dispatch(wrapped('after', { name: 'OrderShipped', id: '7' }))).toBe('2')
  })

  test('for and via come from the spec: the lock expires after `for` seconds, in the `via` store', async () => {
    await bus.dispatch(wrapped('brief', { name: 'OrderShipped', id: '1', for: 60, via: 'redis' }))
    expect((cache.store('redis') as FakeCache).locks.has('oriel_unique_job:OrderShipped:1')).toBe(true)
    expect(cache.locks.size).toBe(0)
    expect(await bus.dispatch(wrapped('blocked', { name: 'OrderShipped', id: '1', for: 60, via: 'redis' }))).toBeUndefined()
    now += 61_000
    expect(await bus.dispatch(wrapped('expired', { name: 'OrderShipped', id: '1', for: 60, via: 'redis' }))).toBe('2')
  })
})

describe('dispatchAfterResponse()', () => {
  test('defers jobs until flushAfterResponse(), then runs them in order', async () => {
    bus.dispatchAfterResponse(new Plain('one'))
    bus.dispatchAfterResponse(new Queued('two'))
    expect(log).toEqual([])
    await bus.flushAfterResponse()
    expect(log).toEqual(['plain one', 'queued two'])
    await bus.flushAfterResponse()
    expect(log).toHaveLength(2)
  })
})

describe('chains', () => {
  test('run in order on the sync connection', async () => {
    await bus.chain([new Label('one'), new Label('two'), new Label('three')]).dispatch()
    expect(log).toEqual(['one', 'two', 'three'])
  })

  test('a failing link runs the catch job and stops the chain', async () => {
    await expect(bus.chain([new Label('one'), new Fails('two'), new Label('three')]).catch(new Label('caught')).dispatch()).rejects.toThrow('two failed')
    expect(log).toEqual(['one', 'fails two', 'caught'])
  })

  test('onConnection() / onQueue() apply to the first job and the rest of the chain', async () => {
    await bus.chain([new Label('one'), new Label('two')]).onConnection('database').onQueue('chains').dispatch()
    const [row] = db.rows('jobs')
    expect(row!.queue).toBe('chains')
    const payload = JSON.parse(String(row!.payload))
    expect(payload).toMatchObject({ chainConnection: 'database', chainQueue: 'chains' })
    expect(payload.chain.map((link: { data: { label: string } }) => link.data.label)).toEqual(['two'])

    const first = await manager.connection('database').pop('chains')
    await (first as unknown as { fire(): Promise<void> }).fire()
    expect(log).toEqual(['one'])
    expect(db.rows('jobs')).toHaveLength(1)
    expect(db.rows('jobs')[0]!.queue).toBe('chains')
  })

  test('an empty chain does nothing', async () => {
    await bus.chain([]).dispatch()
    expect(db.rows('jobs')).toEqual([])
  })
})

describe('batches', () => {
  test('store the batch, run then/finally, and return it', async () => {
    const batch = await bus
      .batch([new Label('a'), new Label('b')])
      .name('Import')
      .then(new Label('then'))
      .catch(new Label('catch'))
      .finally(new Label('finally'))
      .dispatch()
    expect(log).toEqual(['a', 'b', 'then', 'finally'])
    expect(batch).toMatchObject({ name: 'Import', totalJobs: 2, pendingJobs: 0, failedJobs: 0 })
    expect(batch.finished()).toBe(true)
    expect(batch.progress()).toBe(100)
    expect((await bus.findBatch(batch.id))?.id).toBe(batch.id)
  })

  test('a failure cancels the batch and runs catch; the error surfaces after every job was pushed', async () => {
    await expect(bus.batch([new Fails('x'), new Label('b')]).catch(new Label('catch')).finally(new Label('finally')).dispatch()).rejects.toThrow('x failed')
    expect(log).toEqual(['fails x', 'catch', 'b', 'finally'])
    const [row] = db.rows('job_batches')
    expect(row).toMatchObject({ total_jobs: 2, pending_jobs: 1, failed_jobs: 1 })
    expect(row!.cancelled_at).not.toBeNull()
  })

  test('onConnection() / onQueue() / allowFailures()', async () => {
    const batch = await bus.batch([new Label('a')]).onConnection('database').onQueue('batches').allowFailures().dispatch()
    expect(db.rows('jobs')[0]!.queue).toBe('batches')
    expect(JSON.parse(String(db.rows('jobs')[0]!.payload)).batchId).toBe(batch.id)
    expect(batch).toMatchObject({ totalJobs: 1, pendingJobs: 1 })
    expect(JSON.parse(String(db.rows('job_batches')[0]!.options))).toMatchObject({ allowFailures: true, connection: 'database', queue: 'batches' })
  })

  test('a batched job with a delay is queued with it, as Laravel\'s bulk(); the others are available at once', async () => {
    const seconds = () => Math.floor(now / 1000)
    const later = Object.assign(new Label('later'), { delay: 90 })
    const sooner = Object.assign(new Label('sooner'), { delay: 30 })
    await bus.batch([new Label('now'), later, sooner]).onConnection('database').dispatch()
    expect(db.rows('jobs').map((row) => row.available_at)).toEqual([seconds(), seconds() + 90, seconds() + 30])
  })

  test('an empty batch is finished at once', async () => {
    const batch = await bus.batch([]).then(new Label('then')).dispatch()
    expect(batch.finished()).toBe(true)
    expect(log).toEqual([])
  })

  test('without a batch repository, batches throw; findBatch() returns undefined', async () => {
    const { container: bare } = makeContainer()
    bare.instance(QueueManagerToken, manager)
    const plain = new Dispatcher(bare)
    await expect(plain.batch([new Label('a')]).dispatch()).rejects.toThrow(BatchingUnavailableError)
    expect(await plain.findBatch('x')).toBeUndefined()
  })
})
