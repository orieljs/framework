import { join } from 'node:path'
import {
  CacheManager,
  ClassRegistry as ClassRegistryToken,
  ConfigRepository,
  DatabaseManager,
  FailedJobProvider,
  QueueManager as QueueManagerToken,
  type CommandContext,
  type ConsoleKernel,
} from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import type { Container } from '@orieljs/container'
import {
  createPayload,
  DatabaseFailedJobProvider,
  discoverClasses,
  discoverJobs,
  QueueManager,
  registerQueueCommands,
  RESTART_CACHE_KEY,
  workerOptionsFrom,
  type QueueCommandContext,
} from '@orieljs/queue'
import { ClassRegistry } from '@orieljs/support'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { FakeCache } from './support/FakeCache'
import { FakeDatabaseManager } from './support/FakeDatabase'
import { makeContainer } from './support/fixtures'

type Handler = (this: CommandContext, ...args: unknown[]) => number | void | Promise<number | void>

/** Records closure commands and their descriptions; run() calls one with a fake command object. */
class FakeKernel {
  readonly commands = new Map<string, { signature: string; handler: Handler }>()
  readonly descriptions = new Map<string, string>()
  output: string[] = []

  command(signature: string, handler: Handler) {
    const name = signature.split(' ')[0]!
    this.commands.set(name, { signature, handler })
    const command = {
      signature,
      description: '',
      handle: () => undefined,
      purpose: (description: string) => {
        this.descriptions.set(name, description)
        return command
      },
    }
    return command
  }

  async run(name: string, options: Record<string, unknown> = {}, args: Record<string, unknown> = {}): Promise<number | void> {
    const entry = this.commands.get(name)
    if (!entry) throw new Error(`No command ${name}`)
    const command = {
      signature: entry.signature,
      description: '',
      handle: () => undefined,
      option: (key: string) => options[key],
      argument: (key: string) => args[key],
      info: (message: string) => this.output.push(`INFO ${message}`),
      line: (message: string) => this.output.push(message),
      error: (message: string) => this.output.push(`ERROR ${message}`),
    }
    return entry.handler.call(command as unknown as CommandContext)
  }
}

const fixtureApp = join(import.meta.dirname, 'fixtures/app')
const ran = ((globalThis as { __orielQueueFixture?: string[] }).__orielQueueFixture ??= [])
const log: string[] = []

class Greet {
  constructor(public name: string) {}
  handle() {
    log.push(`hello ${this.name}`)
  }
}

class Explode {
  handle() {
    throw new Error('kaboom')
  }
}

let container: Container
let db: FakeDatabaseManager
let kernel: FakeKernel
let manager: QueueManager
let production = false

beforeEach(() => {
  log.length = 0
  ran.length = 0
  production = false
  ;({ container } = makeContainer())
  db = new FakeDatabaseManager()
  container.instance(DatabaseManager, db)
  container.instance(
    ConfigRepository,
    new Repository({
      queue: {
        default: 'database',
        connections: { database: { driver: 'database', queue: 'default', retry_after: 90 }, sync: { driver: 'sync' } },
      },
    }),
  )
  container.instance(FailedJobProvider, new DatabaseFailedJobProvider(() => db.connection()))
  manager = new QueueManager(container)
  container.instance(QueueManagerToken, manager)
  kernel = new FakeKernel()
  const context: QueueCommandContext = {
    app: { isProduction: () => production, appPath: (path = '') => join(fixtureApp, path) },
    container,
  }
  registerQueueCommands(kernel as unknown as ConsoleKernel, context)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

test('registers Laravel\'s queue commands', () => {
  expect([...kernel.commands.keys()]).toEqual(['queue:work', 'queue:restart', 'queue:failed', 'queue:retry', 'queue:forget', 'queue:flush', 'queue:clear'])
  expect(kernel.commands.get('queue:work')!.signature).toContain('{--stop-when-empty : Stop when the queue is empty}')
  expect(kernel.commands.get('queue:retry')!.signature).toContain('{id?* : ')
})

test('gives every command Laravel\'s description', () => {
  expect(Object.fromEntries(kernel.descriptions)).toEqual({
    'queue:work': 'Start processing jobs on the queue as a daemon',
    'queue:restart': 'Restart queue worker daemons after their current job',
    'queue:failed': 'List all of the failed queue jobs',
    'queue:retry': 'Retry a failed queue job',
    'queue:forget': 'Delete a failed queue job',
    'queue:flush': 'Flush all of the failed queue jobs',
    'queue:clear': 'Delete all of the jobs from the specified queue',
  })
})

describe('discovery', () => {
  test('discoverJobs() registers exported classes with a handle() method, recursively', async () => {
    const registry = new ClassRegistry()
    expect(await discoverJobs(join(fixtureApp, 'Jobs'), registry)).toEqual(['PruneReports', 'SendReport'])
    expect(registry.has('NotAJobHelper')).toBe(false)
    expect(await discoverJobs(join(fixtureApp, 'Missing'), registry)).toEqual([])
  })

  test('discoverClasses() registers every exported class, but not functions or constants', async () => {
    const registry = new ClassRegistry()
    expect(await discoverClasses(join(fixtureApp, 'Mail'), registry)).toEqual(['OrderShipped'])
    expect(registry.has('formatOrder')).toBe(false)
    expect(registry.has('MAIL_FROM')).toBe(false)
  })

  test('a class name collision with an already-registered different class rejects with a namespacing suggestion', async () => {
    class OrderShipped {}
    const registry = new ClassRegistry()
    registry.register(OrderShipped)
    await expect(discoverClasses(join(fixtureApp, 'Mail'), registry)).rejects.toThrow(
      /register\(OrderShipped, 'Mail\.OrderShipped'\)/,
    )
  })
})

describe('queue:work', () => {
  test('works the queue, printing RUNNING and DONE lines', async () => {
    await manager.push(new Greet('Ada'))
    expect(await kernel.run('queue:work', { 'stop-when-empty': true, sleep: '0', memory: '0' })).toBe(0)
    expect(log).toEqual(['hello Ada'])
    expect(kernel.output[0]).toBe('INFO Processing jobs from the [default] queue.')
    expect(kernel.output[1]).toMatch(/^ {2}\d{4}-\d\d-\d\d \d\d:\d\d:\d\d Greet RUNNING$/)
    expect(kernel.output[2]).toMatch(/Greet \d+ms DONE$/)
  })

  test('discovers app/Jobs, so it can run jobs this process never registered', async () => {
    const elsewhere = new ClassRegistry()
    const { SendReport } = await import('./fixtures/app/Jobs/SendReport')
    await manager.pushRaw(createPayload(new SendReport(42), elsewhere))
    expect(container.make(ClassRegistryToken).has('SendReport')).toBe(false)
    await kernel.run('queue:work', { 'stop-when-empty': true, sleep: '0', memory: '0' })
    expect(ran).toEqual(['report 42'])
  })

  test('discovers app/Events, app/Listeners, app/Mail and app/Notifications, so the objects jobs carry restore', async () => {
    const elsewhere = new ClassRegistry()
    const { OrderShipped } = await import('./fixtures/app/Mail/OrderShipped')
    class Deliver {
      constructor(public mailable: unknown) {}
      handle() {
        log.push(`deliver ${String(this.mailable instanceof OrderShipped)} ${(this.mailable as { orderId: number }).orderId}`)
      }
    }
    const registry = container.make(ClassRegistryToken)
    registry.register(Deliver)
    await manager.pushRaw(createPayload(new Deliver(new OrderShipped(7)), elsewhere))
    expect(registry.has('OrderShipped')).toBe(false)
    await kernel.run('queue:work', { 'stop-when-empty': true, sleep: '0', memory: '0' })
    expect(log).toEqual(['deliver true 7'])
    for (const name of ['PodcastPublished', 'SendPodcastNotification', 'InvoicePaid']) expect(registry.has(name)).toBe(true)
  })

  test('--queue lists several queues and --once runs one job', async () => {
    await manager.push(new Greet('one'), 'high')
    await manager.push(new Greet('two'), 'high')
    expect(await kernel.run('queue:work', { queue: 'high,low', once: true, sleep: '0', memory: '0' })).toBe(0)
    expect(log).toEqual(['hello one'])
    expect(kernel.output[0]).toBe('INFO Processing jobs from the [high,low] queues.')
  })

  test('failures print FAIL and the error class, never the message (it may carry payload data)', async () => {
    await manager.push(new Explode())
    await kernel.run('queue:work', { 'stop-when-empty': true, sleep: '0', memory: '0' })
    expect(kernel.output.some((line) => line.endsWith('Explode FAIL'))).toBe(true)
    expect(kernel.output).toContain('ERROR Explode: Error')
    expect(kernel.output.some((line) => line.includes('kaboom'))).toBe(false)
  })

  test('--once exits 1 when the job timed out', async () => {
    class Slow {
      timeout = 0.05
      handle() {
        return new Promise(() => {}) // never settles
      }
    }
    await manager.push(new Slow())
    expect(await kernel.run('queue:work', { once: true, sleep: '0', memory: '0' })).toBe(1)
  })

  test('workerOptionsFrom() maps the options, with Laravel\'s defaults', () => {
    const options: Record<string, unknown> = { tries: '3', backoff: '1,5', timeout: '0', 'stop-when-empty': true, 'max-jobs': '10' }
    expect(workerOptionsFrom((name) => options[name])).toEqual({
      name: 'default',
      backoff: '1,5',
      memory: 128,
      timeout: 0,
      sleep: 3,
      maxTries: 3,
      stopWhenEmpty: true,
      maxJobs: 10,
      maxTime: 0,
      rest: 0,
    })
  })
})

describe('queue:restart', () => {
  test('stores the restart timestamp in the cache', async () => {
    const cache = new FakeCache()
    container.instance(CacheManager, cache)
    expect(await kernel.run('queue:restart')).toBe(0)
    expect(typeof (await cache.get(RESTART_CACHE_KEY))).toBe('number')
    expect(kernel.output).toEqual(['INFO Broadcasting queue restart signal.'])
  })

  test('fails without a cache', async () => {
    expect(await kernel.run('queue:restart')).toBe(1)
    expect(kernel.output[0]).toMatch(/^ERROR queue:restart needs a cache store/)
  })
})

describe('failed jobs', () => {
  async function failOne(): Promise<string> {
    await manager.connection('sync').push(new Explode()).catch(() => {})
    return (await container.make(FailedJobProvider).all())[0]!.id
  }

  test('queue:failed lists them, or says there are none', async () => {
    await kernel.run('queue:failed')
    expect(kernel.output).toEqual(['INFO No failed jobs found.'])
    const id = await failOne()
    kernel.output = []
    await kernel.run('queue:failed')
    expect(kernel.output[0]).toMatch(new RegExp(`^ {2}\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d ${id} sync@default Explode$`))
  })

  test('queue:retry pushes the job back with attempts reset, and forgets it', async () => {
    const id = await failOne()
    const failed = (await container.make(FailedJobProvider).find(id))!
    container.make(ConfigRepository).set('queue.connections.sync', { driver: 'database' })
    await manager.disconnect('sync')
    expect(await kernel.run('queue:retry', {}, { id: [id] })).toBe(0)
    expect(kernel.output).toEqual(['INFO Pushing failed queue jobs back onto the queue.', `  ${id} DONE`])
    expect(await container.make(FailedJobProvider).find(id)).toBeUndefined()
    const [row] = db.rows('jobs')
    expect(row).toMatchObject({ queue: 'default', attempts: 0 })
    expect(JSON.parse(String(row!.payload))).toMatchObject({ uuid: failed.payload.uuid, job: 'Explode', attempts: 0 })
  })

  test('queue:retry recomputes retryUntil() from the restored job instance\'s own fields', async () => {
    let now = Date.now()
    const dateSpy = vi.spyOn(Date, 'now').mockImplementation(() => now)
    class Deadlined {
      offsetMs = 60_000
      retryUntil() {
        return Date.now() + this.offsetMs
      }
      handle() {
        throw new Error('not yet')
      }
    }
    await manager.connection('sync').push(new Deadlined()).catch(() => {})
    const id = (await container.make(FailedJobProvider).all())[0]!.id
    container.make(ConfigRepository).set('queue.connections.sync', { driver: 'database' })
    await manager.disconnect('sync')
    now += 120_000 // time passes before the retry
    expect(await kernel.run('queue:retry', {}, { id: [id] })).toBe(0)
    const [row] = db.rows('jobs')
    // Only correct if retryUntil() ran on an instance with offsetMs restored, not a bare Object.create(cls.prototype).
    expect(JSON.parse(String(row!.payload))).toMatchObject({ retryUntil: now + 60_000 })
    dateSpy.mockRestore()
  })

  test('queue:retry all / --queue, and unknown ids', async () => {
    await failOne()
    await failOne()
    container.make(ConfigRepository).set('queue.connections.sync', { driver: 'database' })
    await manager.disconnect('sync')
    expect(await kernel.run('queue:retry', { queue: 'other' }, { id: [] })).toBe(0)
    expect(kernel.output).toEqual(['INFO No retryable jobs found.'])
    await kernel.run('queue:retry', {}, { id: ['all'] })
    expect(db.rows('jobs')).toHaveLength(2)
    kernel.output = []
    expect(await kernel.run('queue:retry', {}, { id: ['nope'] })).toBe(1)
    expect(kernel.output).toContain('ERROR Unable to find failed job with ID [nope].')
  })

  test('queue:forget and queue:flush', async () => {
    const id = await failOne()
    expect(await kernel.run('queue:forget', {}, { id })).toBe(0)
    expect(await kernel.run('queue:forget', {}, { id })).toBe(1)
    expect(kernel.output).toEqual(['INFO Failed job deleted successfully.', 'ERROR No failed job matches the given ID.'])
    await failOne()
    await kernel.run('queue:flush')
    expect(await container.make(FailedJobProvider).all()).toEqual([])
    expect(kernel.output.at(-1)).toBe('INFO All failed jobs deleted successfully.')
  })
})

describe('queue:clear', () => {
  test('clears a queue, and needs --force in production', async () => {
    await manager.push(new Greet('a'))
    await manager.push(new Greet('b'))
    await manager.push(new Greet('c'), 'other')
    expect(await kernel.run('queue:clear')).toBe(0)
    expect(kernel.output).toEqual(['INFO Cleared 2 jobs from the [default] queue'])
    expect(await manager.size('other')).toBe(1)

    production = true
    expect(await kernel.run('queue:clear', { queue: 'other' })).toBe(1)
    expect(await kernel.run('queue:clear', { queue: 'other', force: true })).toBe(0)
    expect(kernel.output.slice(1)).toEqual(['ERROR Application in production. Use --force to run this command.', 'INFO Cleared 1 job from the [other] queue'])
  })
})
