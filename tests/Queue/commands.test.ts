import type { SpawnOptions } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import {
  Application as ApplicationToken,
  CacheManager,
  ClassRegistry as ClassRegistryToken,
  ConfigRepository,
  DatabaseManager,
  FailedJobProvider,
  MaintenanceMode,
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
  registerAppClasses,
  registerQueueCommands,
  RESTART_CACHE_KEY,
  workerOptionsFrom,
  type QueueCommandContext,
  type SpawnWorker,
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
const sameNameApp = join(import.meta.dirname, 'fixtures/same-name')
let appRoot = fixtureApp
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
let spawned: Array<{ command: string; args: string[]; cwd: string | URL | undefined }>

/** queue:listen's processes: each prints the queue:work banner and a DONE line, then exits 0. */
const spawn = ((command: string, args: string[], options: SpawnOptions) => {
  spawned.push({ command, args, cwd: options.cwd })
  const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough(), kill: () => true })
  child.stdout.end('Processing jobs from the [default] queue.\n  2026-10-11 10:00:00 Greet 2ms DONE\n')
  child.stderr.end('Explode: Error\n')
  setImmediate(() => child.emit('close', 0, null))
  return child
}) as unknown as SpawnWorker

beforeEach(() => {
  log.length = 0
  ran.length = 0
  appRoot = fixtureApp
  production = false
  spawned = []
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
    app: { isProduction: () => production, appPath: (path = '') => join(appRoot, path), basePath: () => appRoot },
    container,
    spawn,
  }
  registerQueueCommands(kernel as unknown as ConsoleKernel, context)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

test('registers Laravel\'s queue commands', () => {
  expect([...kernel.commands.keys()]).toEqual(['queue:work', 'queue:listen', 'queue:restart', 'queue:failed', 'queue:retry', 'queue:forget', 'queue:flush', 'queue:clear'])
  expect(kernel.commands.get('queue:work')!.signature).toContain('{--stop-when-empty : Stop when the queue is empty}')
  expect(kernel.commands.get('queue:retry')!.signature).toContain('{id?* : ')
})

test('gives every command Laravel\'s description', () => {
  expect(Object.fromEntries(kernel.descriptions)).toEqual({
    'queue:work': 'Start processing jobs on the queue as a daemon',
    'queue:listen': 'Listen to a given queue',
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

describe('same-name app classes', () => {
  const seen = ((globalThis as { __orielSameName?: string[] }).__orielSameName ??= [])

  test('classes sharing a name are named by their folder; a unique one keeps its bare name', async () => {
    const registry = new ClassRegistry()
    await registerAppClasses(sameNameApp, registry)
    const { OrderShipped: Event } = await import('./fixtures/same-name/Events/OrderShipped')
    const { OrderShipped: Mail } = await import('./fixtures/same-name/Mail/OrderShipped')
    expect(registry.nameOf(Event)).toBe('Events.OrderShipped')
    expect(registry.nameOf(Mail)).toBe('Mail.OrderShipped')
    expect(registry.has('Carry')).toBe(true)
    expect(registry.has('OrderShipped')).toBe(false)
  })

  test('the dispatching process and the worker name a shared name the same way', async () => {
    const { OrderShipped: Mail } = await import('./fixtures/same-name/Mail/OrderShipped')
    const { Carry } = await import('./fixtures/same-name/Jobs/Carry')
    appRoot = sameNameApp
    seen.length = 0
    container.instance(ApplicationToken, { appPath: (path = '') => join(appRoot, path) } as never)
    await container.make(QueueManagerToken).push(new Carry(new Mail(3)))
    const worker = new ClassRegistry()
    await registerAppClasses(sameNameApp, worker)
    expect(worker.nameOf(Mail)).toBe(container.make(ClassRegistryToken).nameOf(Mail))
  })

  test('queue:work starts with an event and a mailable both named OrderShipped, and each runs as itself', async () => {
    const { OrderShipped: Event } = await import('./fixtures/same-name/Events/OrderShipped')
    const { OrderShipped: Mail } = await import('./fixtures/same-name/Mail/OrderShipped')
    const { Carry } = await import('./fixtures/same-name/Jobs/Carry')
    appRoot = sameNameApp
    seen.length = 0
    const elsewhere = new ClassRegistry()
    await registerAppClasses(sameNameApp, elsewhere)
    await manager.pushRaw(createPayload(new Carry(new Event(1)), elsewhere))
    await manager.pushRaw(createPayload(new Carry(new Mail(2)), elsewhere))
    expect(await kernel.run('queue:work', { 'stop-when-empty': true, sleep: '0', memory: '0' })).toBe(0)
    expect(seen).toEqual(['OrderShipped event 1', 'OrderShipped mail 2'])
  })

  test('a payload with an alpha.14 bare name still runs', async () => {
    const elsewhere = new ClassRegistry()
    const { SendReport } = await import('./fixtures/app/Jobs/SendReport')
    await manager.pushRaw(createPayload(new SendReport(5), elsewhere))
    expect(JSON.parse(JSON.stringify(elsewhere.nameOf(SendReport)))).toBe('SendReport')
    await kernel.run('queue:work', { 'stop-when-empty': true, sleep: '0', memory: '0' })
    expect(ran).toEqual(['report 5'])
  })

  test('a module that fails to import is skipped with a warning naming it, and dispatching goes on', async () => {
    const { Carry } = await import('./fixtures/broken-import/Jobs/Carry')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    container.instance(ApplicationToken, { appPath: (path = '') => join(import.meta.dirname, 'fixtures/broken-import', path) } as never)
    await container.make(QueueManagerToken).push(new Carry({ kind: 'x', orderId: 1 }))
    await container.make(QueueManagerToken).push(new Carry({ kind: 'x', orderId: 2 }))
    expect(warn.mock.calls.flat().join(' ')).toContain('Notifications/NeedsKey.ts')
    expect(container.make(ClassRegistryToken).nameOf(Carry)).toBe('Carry')
  })

  test('an explicit registration keeps its name, and its namesake keeps the bare one', async () => {
    const { OrderShipped: Event } = await import('./fixtures/same-name/Events/OrderShipped')
    const { OrderShipped: Mail } = await import('./fixtures/same-name/Mail/OrderShipped')
    const registry = new ClassRegistry()
    registry.register(Mail, 'Shop.OrderShipped')
    await registerAppClasses(sameNameApp, registry)
    expect(registry.nameOf(Mail)).toBe('Shop.OrderShipped')
    expect(registry.nameOf(Event)).toBe('OrderShipped')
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

  test('the default --memory leaves room for a Node app\'s heap: several jobs run, then exit 0', async () => {
    // A Node app on tsx holds about 115 MB of V8 heap at idle and more once it has run a job; 160 MB stands for that.
    const real = process.memoryUsage()
    vi.spyOn(process, 'memoryUsage').mockReturnValue({ ...real, heapUsed: 160 * 1024 * 1024 })
    for (const name of ['one', 'two', 'three']) await manager.push(new Greet(name))
    expect(await kernel.run('queue:work', { 'stop-when-empty': true, sleep: '0' })).toBe(0)
    expect(log).toEqual(['hello one', 'hello two', 'hello three'])
  })

  test('--memory=1 still stops the worker with exit 12 after its first job', async () => {
    for (const name of ['one', 'two']) await manager.push(new Greet(name))
    expect(await kernel.run('queue:work', { 'stop-when-empty': true, sleep: '0', memory: '1' })).toBe(12)
    expect(log).toEqual(['hello one'])
  })

  test('--memory defaults to 512 and its help says what it measures', () => {
    expect(kernel.commands.get('queue:work')!.signature).toContain(
      '{--memory=512 : The memory limit in megabytes, measured as V8 heap in use (a Node app on tsx uses about 115 MB at idle)}',
    )
  })

  test('workerOptionsFrom() maps the options, with Laravel\'s defaults except --memory', () => {
    const options: Record<string, unknown> = { tries: '3', backoff: '1,5', timeout: '0', 'stop-when-empty': true, 'max-jobs': '10' }
    expect(workerOptionsFrom((name) => options[name])).toEqual({
      name: 'default',
      backoff: '1,5',
      memory: 512,
      timeout: 0,
      sleep: 3,
      maxTries: 3,
      stopWhenEmpty: true,
      maxJobs: 10,
      maxTime: 0,
      rest: 0,
      force: false,
    })
    expect(workerOptionsFrom((name) => ({ force: true })[name as 'force']).force).toBe(true)
  })

  test('queue:work and queue:listen take --force', () => {
    for (const name of ['queue:work', 'queue:listen']) {
      expect(kernel.commands.get(name)!.signature).toContain('{--force : Force the worker to run even in maintenance mode}')
    }
  })

  test('queue:work --once while the app is down sleeps and takes no job; with --force it works it', async () => {
    container.instance(MaintenanceMode, {
      active: async () => true,
      data: async () => ({ status: 503 }),
      activate: async () => {},
      deactivate: async () => {},
    })
    await manager.push(new Greet('Ada'))
    expect(await kernel.run('queue:work', { once: true, sleep: '0', memory: '0' })).toBe(0)
    expect(await manager.size()).toBe(1)
    expect(await kernel.run('queue:work', { once: true, sleep: '0', memory: '0', force: true })).toBe(0)
    expect(await manager.size()).toBe(0)
  })
})

describe('queue:listen', () => {
  test("runs one queue:work --once per job with the listener's options, and shows the banner once", async () => {
    let pending = 2
    vi.spyOn(manager.connection('database'), 'size').mockImplementation(async () => pending--)
    const options = { 'stop-when-empty': true, sleep: '0', tries: '3', timeout: '120', memory: '256', backoff: '5' }
    expect(await kernel.run('queue:listen', options)).toBe(0)
    expect(spawned).toHaveLength(2)
    expect(spawned.map((process) => process.cwd)).toEqual([fixtureApp, fixtureApp])
    expect(spawned[0]!.args.slice(-10)).toEqual(['queue:work', 'database', '--once', '--name=default', '--queue=default', '--backoff=5', '--memory=256', '--sleep=0', '--tries=3', '--timeout=120'])
    expect(kernel.output.filter((line) => line.includes('Processing jobs'))).toEqual(['INFO Processing jobs from the [default] queue.'])
    expect(kernel.output.filter((line) => line.endsWith('DONE'))).toHaveLength(2)
    expect(kernel.output).toContain('ERROR Explode: Error')
  })

  test('listens on the connection and queues given, as queue:work does', async () => {
    vi.spyOn(manager.connection('sync'), 'size').mockResolvedValueOnce(1).mockResolvedValue(0)
    expect(await kernel.run('queue:listen', { 'stop-when-empty': true, queue: 'high,low' }, { connection: 'sync' })).toBe(0)
    expect(spawned[0]!.args.slice(-9, -7)).toEqual(['sync', '--once'])
    expect(spawned[0]!.args).toContain('--queue=high,low')
    expect(kernel.output[0]).toBe('INFO Processing jobs from the [high,low] queues.')
  })

  test('its options default as Laravel\'s, except --memory', () => {
    const signature = kernel.commands.get('queue:listen')!.signature
    for (const option of ['{--sleep=3 ', '{--tries=1 ', '{--timeout=60 ', '{--backoff=0 ', '{--rest=0 ', '{--memory=512 ', '{--stop-when-empty ']) expect(signature).toContain(option)
  })
})

test('queue:listen --force passes it on', async () => {
  vi.spyOn(manager.connection('database'), 'size').mockResolvedValueOnce(1).mockResolvedValue(0)
  expect(await kernel.run('queue:listen', { 'stop-when-empty': true, sleep: '0', force: true })).toBe(0)
  expect(spawned[0]!.args.at(-1)).toBe('--force')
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
