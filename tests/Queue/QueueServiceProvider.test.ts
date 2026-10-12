import {
  BatchRepository,
  ConfigRepository,
  ConsoleKernel,
  DatabaseManager,
  FailedJobProvider,
  QueueManager as QueueManagerToken,
} from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import { Container } from '@orieljs/container'
import { Application } from '@orieljs/foundation'
import {
  DatabaseBatchRepository,
  DatabaseFailedJobProvider,
  defaultWorkerOptions,
  NullFailedJobProvider,
  Queue,
  QueueManager,
  QueueServiceProvider,
  Worker,
} from '@orieljs/queue'
import { afterEach, describe, expect, test } from 'vitest'
import { FakeDatabaseManager } from './support/FakeDatabase'

const log: string[] = []

class Greet {
  constructor(public name: string) {}
  handle() {
    log.push(`hello ${this.name}`)
  }
}

async function makeApp(config: Record<string, unknown> = {}, bindings: (app: Application) => void = () => {}): Promise<Application> {
  const app = new Application('/srv/app')
  app.instance(ConfigRepository, new Repository(config))
  bindings(app)
  await app.register(QueueServiceProvider)
  await app.boot()
  return app
}

afterEach(() => {
  log.length = 0
  Container.setInstance(undefined)
})

describe('QueueServiceProvider', () => {
  test('merges Laravel 11\'s queue config; the app\'s values win', async () => {
    const app = await makeApp({ queue: { default: 'sync' } })
    const config = app.make(ConfigRepository)
    expect(config.get('queue.default')).toBe('sync')
    expect(config.get('queue.connections.database')).toMatchObject({ driver: 'database', table: 'jobs', queue: 'default', retry_after: 90 })
    expect(config.get('queue.connections.redis')).toMatchObject({ driver: 'redis', queue: 'default', retry_after: 90, block_for: null })
    expect(config.get('queue.batching')).toMatchObject({ table: 'job_batches' })
    expect(config.get('queue.failed')).toMatchObject({ driver: 'database-uuids', table: 'failed_jobs' })
    expect((await makeApp()).make(ConfigRepository).get('queue.default')).toBe('database')
  })

  test('binds the QueueManager as a singleton, and the Queue facade uses it', async () => {
    const app = await makeApp({ queue: { default: 'sync' } })
    const manager = app.make(QueueManagerToken)
    expect(manager).toBeInstanceOf(QueueManager)
    expect(app.make(QueueManagerToken)).toBe(manager)
    expect(app.make(QueueManager)).toBe(manager)
    expect(Queue.getFacadeRoot()).toBe(manager)
    await app.run(() => Queue.push(new Greet('facade')))
    expect(log).toEqual(['hello facade'])
  })

  test('the failed job provider follows queue.failed and the DatabaseManager binding', async () => {
    const withDb = await makeApp({}, (app) => app.instance(DatabaseManager, new FakeDatabaseManager()))
    expect(withDb.make(FailedJobProvider)).toBeInstanceOf(DatabaseFailedJobProvider)
    expect((await makeApp()).make(FailedJobProvider)).toBeInstanceOf(NullFailedJobProvider)
    const nulled = await makeApp({ queue: { failed: { driver: 'null' } } }, (app) => app.instance(DatabaseManager, new FakeDatabaseManager()))
    expect(nulled.make(FailedJobProvider)).toBeInstanceOf(NullFailedJobProvider)
    const unknown = await makeApp({ queue: { failed: { driver: 'dynamodb' } } })
    expect(() => unknown.make(FailedJobProvider)).toThrow('No connector for [dynamodb].')
  })

  test('binds the batch repository on queue.batching', async () => {
    const db = new FakeDatabaseManager()
    const app = await makeApp({ queue: { batching: { database: 'batches', table: 'my_batches' } } }, (a) => a.instance(DatabaseManager, db))
    const repository = app.make(BatchRepository)
    expect(repository).toBeInstanceOf(DatabaseBatchRepository)
    await repository.store({ name: 'x', then: [], catch: [], finally: [], allowFailures: false })
    expect(db.rows('my_batches')).toHaveLength(1)
    expect(db.connectionsUsed).toContain('batches')
  })

  test('does not bind the batch repository without a DatabaseManager', async () => {
    const app = await makeApp()
    expect(app.bound(BatchRepository)).toBe(false)
  })

  test('registers the queue commands when a ConsoleKernel is bound, and boots fine without one', async () => {
    const names: string[] = []
    const kernel = {
      command: (signature: string) => {
        names.push(signature.split(' ')[0]!)
        const command = { signature, description: '', handle: () => undefined, purpose: () => command }
        return command
      },
    }
    await makeApp({}, (app) => app.instance(ConsoleKernel, kernel as unknown as ConsoleKernel))
    expect(names).toEqual(['queue:work', 'queue:listen', 'queue:restart', 'queue:failed', 'queue:retry', 'queue:forget', 'queue:flush', 'queue:clear'])
    await expect(makeApp()).resolves.toBeInstanceOf(Application)
  })

  test('end to end on the database driver: push, work, failed jobs', async () => {
    const db = new FakeDatabaseManager()
    const app = await makeApp({ queue: { default: 'database' } }, (a) => a.instance(DatabaseManager, db))
    class Broken {
      handle() {
        throw new Error('broken')
      }
    }
    await Queue.push(new Greet('worker'))
    await Queue.push(new Broken())
    const worker = new Worker(app.make(QueueManagerToken), app, { exception: () => {} })
    await worker.daemon('database', 'default', { ...defaultWorkerOptions(), stopWhenEmpty: true, sleep: 0, memory: 0 })
    expect(log).toEqual(['hello worker'])
    expect(await app.make(FailedJobProvider).all()).toHaveLength(1)
    expect(db.rows('jobs')).toEqual([])
  })
})
