import { Dispatcher as Bus } from '@orieljs/bus'
import { BusDispatcher, ConfigRepository, DatabaseManager, EventDispatcher, ExceptionHandler, FailedJobProvider, QueueManager as QueueManagerToken } from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import type { Container } from '@orieljs/container'
import { Dispatcher } from '@orieljs/events'
import {
  DatabaseFailedJobProvider,
  defaultWorkerOptions,
  JobFailed,
  JobProcessed,
  JobProcessing,
  JobQueued,
  QueueManager,
  Worker,
  type WorkerOptions,
} from '@orieljs/queue'
import { beforeEach, describe, expect, test } from 'vitest'
import { FakeDatabaseManager } from './support/FakeDatabase'
import { FakeModel, makeContainer } from './support/fixtures'

const log: string[] = []
let container: Container
let manager: QueueManager
let worker: Worker
let events: Dispatcher
const seen: string[] = []

const options = (overrides: Partial<WorkerOptions> = {}): WorkerOptions => ({ ...defaultWorkerOptions(), sleep: 0, memory: 0, stopWhenEmpty: true, ...overrides })

class Greet {
  constructor(public name: string) {}
  handle() {
    log.push(`hello ${this.name}`)
  }
}

class Member extends FakeModel {}
class Welcome {
  constructor(public member: Member) {}
  handle() {
    log.push(`welcome ${String(this.member.getKey())}`)
  }
}
class Explode {
  tries = 2
  handle() {
    throw new Error('boom')
  }
}

const describeEvent = (event: object): string => {
  if (event instanceof JobQueued) return `queued ${event.connectionName}:${event.queue} #${event.id} ${event.job.constructor.name} delay ${String(event.delay)}`
  if (event instanceof JobProcessing) return `processing ${event.connectionName} ${event.job.payload().displayName}`
  if (event instanceof JobProcessed) return `processed ${event.connectionName} ${event.job.payload().displayName}`
  if (event instanceof JobFailed) return `failed ${event.connectionName} ${event.job.payload().displayName}: ${(event.exception as Error).message}`
  return 'other'
}

beforeEach(() => {
  log.length = 0
  seen.length = 0
  ;({ container } = makeContainer())
  const db = new FakeDatabaseManager()
  container.instance(DatabaseManager, db)
  container.instance(
    ConfigRepository,
    new Repository({ queue: { default: 'database', connections: { database: { driver: 'database', queue: 'default', retry_after: 90 }, sync: { driver: 'sync' } } } }),
  )
  container.instance(FailedJobProvider, new DatabaseFailedJobProvider(() => db.connection()))
  events = new Dispatcher(container)
  container.instance(EventDispatcher, events)
  const record = (event: object) => void seen.push(describeEvent(event))
  events.listen(JobQueued, record)
  events.listen(JobProcessing, record)
  events.listen(JobProcessed, record)
  events.listen(JobFailed, record)
  manager = new QueueManager(container)
  container.instance(QueueManagerToken, manager)
  worker = new Worker(manager, container)
})

describe('queue job events', () => {
  test('a database push dispatches JobQueued with its id, payload and delay', async () => {
    const queued: JobQueued[] = []
    events.listen(JobQueued, (event: JobQueued) => void queued.push(event))
    const id = await manager.connection('database').push(new Greet('Ada'))
    await manager.connection('database').later(30, new Greet('Bo'), 'mail')
    expect(seen).toEqual([`queued database:default #${id} Greet delay undefined`, 'queued database:mail #2 Greet delay 30'])
    expect(queued[0]!.payload).toMatchObject({ job: 'Greet', data: { name: 'Ada' } })
  })

  test('the worker dispatches JobProcessing then JobProcessed', async () => {
    await manager.connection('database').push(new Greet('Ada'))
    seen.length = 0
    await worker.daemon('database', 'default', options())
    expect(log).toEqual(['hello Ada'])
    expect(seen).toEqual(['processing database Greet', 'processed database Greet'])
  })

  test('a job that fails for good dispatches JobFailed (a released attempt: none)', async () => {
    await manager.connection('database').push(new Explode())
    seen.length = 0
    await worker.runNextJob('database', 'default', options())
    expect(seen).toEqual(['processing database Explode'])
    await worker.runNextJob('database', 'default', options())
    expect(seen).toEqual(['processing database Explode', 'processing database Explode', 'failed database Explode: boom'])
  })

  test('the sync queue dispatches the processing events and JobFailed (no JobQueued, as Laravel 11)', async () => {
    await manager.connection('sync').push(new Greet('Ada'))
    expect(seen).toEqual(['processing sync Greet', 'processed sync Greet'])
    seen.length = 0
    await expect(manager.connection('sync').push(new Explode())).rejects.toThrow('boom')
    expect(seen).toEqual(['processing sync Explode', 'failed sync Explode: boom'])
  })

  test('Queue.before(), after() and failing() receive them', async () => {
    const hooks: string[] = []
    manager.before((event) => void hooks.push(`before ${event.job.payload().displayName}`))
    manager.after((event) => void hooks.push(`after ${event.job.payload().displayName}`))
    manager.failing((event) => void hooks.push(`failing ${(event.exception as Error).message}`))
    await manager.connection('sync').push(new Greet('Ada'))
    await manager.connection('sync').push(new Explode()).catch(() => undefined)
    expect(hooks).toEqual(['before Greet', 'after Greet', 'before Explode', 'failing boom'])
  })

  test('without an EventDispatcher, jobs run as before', async () => {
    const { container: bare } = makeContainer()
    bare.instance(ConfigRepository, new Repository({ queue: { default: 'sync', connections: { sync: { driver: 'sync' } } } }))
    const plain = new QueueManager(bare)
    await plain.connection('sync').push(new Greet('Bo'))
    expect(log).toEqual(['hello Bo'])
    expect(seen).toEqual([])
  })
})

describe('chains', () => {
  test("a chain's next job dispatches JobQueued when the first hands it on", async () => {
    const bus = new Bus(container)
    container.instance(BusDispatcher, bus)
    await bus.chain([new Greet('Ada'), new Greet('Bo')]).dispatch()
    expect(seen).toEqual(['queued database:default #1 Greet delay undefined'])
    seen.length = 0
    await worker.runNextJob('database', 'default', options())
    expect(seen).toEqual(['processing database Greet', 'queued database:default #2 Greet delay undefined', 'processed database Greet'])
  })

  test("a JobQueued listener that throws for the chain's next job is reported; the finished job still counts as processed", async () => {
    const bus = new Bus(container)
    container.instance(BusDispatcher, bus)
    const reported: unknown[] = []
    container.instance(ExceptionHandler, { report: async (error: unknown) => void reported.push(error), render: async () => new Response('', { status: 500 }) } as never)
    await bus.chain([new Greet('Ada'), new Greet('Bo')]).dispatch()
    events.listen(JobQueued, () => {
      throw new Error('the listener broke')
    })
    seen.length = 0
    await worker.runNextJob('database', 'default', options())
    expect(seen).toEqual(['processing database Greet', 'queued database:default #2 Greet delay undefined', 'processed database Greet'])
    expect(reported.map((error) => (error as Error).message)).toEqual(['the listener broke'])
    expect(await manager.connection('database').size()).toBe(1)
  })

  test('a chain on the sync queue dispatches no JobQueued', async () => {
    const bus = new Bus(container)
    container.instance(BusDispatcher, bus)
    await bus.chain([new Greet('Ada'), new Greet('Bo')]).onConnection('sync').dispatch()
    expect(log).toEqual(['hello Ada', 'hello Bo'])
    expect(seen.filter((line) => line.startsWith('queued'))).toEqual([])
  })

  test('a next job whose model is gone is still queued, without JobQueued', async () => {
    const bus = new Bus(container)
    container.instance(BusDispatcher, bus)
    await bus.chain([new Greet('Ada'), new Welcome(await Member.create({ id: 7 }))]).dispatch()
    Member.forget(7)
    seen.length = 0
    await worker.runNextJob('database', 'default', options())
    expect(seen).toEqual(['processing database Greet', 'processed database Greet'])
    expect(await manager.connection('database').size()).toBe(1)
  })
})
