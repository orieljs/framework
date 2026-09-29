import { BusDispatcher, CacheManager, ClassRegistry, ConfigRepository, DatabaseManager, QueueManager } from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import { Container } from '@orieljs/container'
import { Application } from '@orieljs/foundation'
import { Bus, BusServiceProvider, Dispatcher, Queueable } from '@orieljs/bus'
import { defaultWorkerOptions, QueueServiceProvider, Worker } from '@orieljs/queue'
import { afterEach, describe, expect, test } from 'vitest'
import { FakeCache } from '../Queue/support/FakeCache'
import { FakeDatabaseManager } from '../Queue/support/FakeDatabase'
import { Podcast } from '../Queue/support/fixtures'

const log: string[] = []

class ProcessPodcast extends Queueable {
  tries = 2
  constructor(public podcast: Podcast) {
    super()
  }
  handle() {
    log.push(`processed ${String(this.podcast.getAttribute('title'))}`)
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

class ImportProducts extends Queueable {
  uniqueFor = 3600
  constructor(public supplier: string) {
    super()
  }
  uniqueId() {
    return this.supplier
  }
  handle() {
    log.push(`import ${this.supplier}`)
  }
}

async function makeApp(defaultConnection = 'database'): Promise<{ app: Application; db: FakeDatabaseManager }> {
  const app = new Application('/srv/app')
  const db = new FakeDatabaseManager()
  app.instance(ConfigRepository, new Repository({ queue: { default: defaultConnection } }))
  app.instance(DatabaseManager, db)
  app.instance(CacheManager, new FakeCache())
  await app.register(QueueServiceProvider)
  await app.register(BusServiceProvider)
  await app.boot()
  return { app, db }
}

const work = (app: Application) =>
  new Worker(app.make(QueueManager), app, { exception: () => {} }).daemon('database', 'default', {
    ...defaultWorkerOptions(),
    stopWhenEmpty: true,
    sleep: 0,
    memory: 0,
  })

afterEach(() => {
  log.length = 0
  Container.setInstance(undefined)
})

describe('BusServiceProvider', () => {
  test('binds the Dispatcher as a singleton behind the Bus facade', async () => {
    const { app } = await makeApp()
    const bus = app.make(BusDispatcher)
    expect(bus).toBeInstanceOf(Dispatcher)
    expect(app.make(BusDispatcher)).toBe(bus)
    expect(Bus.getFacadeRoot()).toBe(bus)
  })

  test('a model-carrying job goes through the database queue and a worker, re-fetching the model', async () => {
    const { app, db } = await makeApp()
    app.make(ClassRegistry).register(Podcast)
    const podcast = await Podcast.create({ id: 1, title: 'Episode 1' })
    await ProcessPodcast.dispatch(podcast)
    await Podcast.create({ id: 1, title: 'Episode 1 (remastered)' })
    expect(JSON.parse(String(db.rows('jobs')[0]!.payload)).data.podcast).toEqual({ __oriel: 'model', class: 'Podcast', key: 1 })
    await work(app)
    expect(log).toEqual(['processed Episode 1 (remastered)'])
  })

  test('chains and batches run across worker iterations', async () => {
    const { app, db } = await makeApp()
    await Bus.chain([new Step('chain 1'), new Step('chain 2'), new Step('chain 3')]).dispatch()
    const batch = await Bus.batch([new Step('batch a'), new Step('batch b')]).then(new Step('then')).finally(new Step('finally')).dispatch()
    await work(app)
    expect(log).toEqual(['chain 1', 'batch a', 'batch b', 'chain 2', 'then', 'finally', 'chain 3'])
    expect((await Bus.findBatch(batch.id))?.finished()).toBe(true)
    expect(db.rows('jobs')).toEqual([])
  })

  test('unique jobs: duplicates are dropped until the first one has run', async () => {
    const { app, db } = await makeApp()
    await ImportProducts.dispatch('acme')
    await ImportProducts.dispatch('acme')
    expect(db.rows('jobs')).toHaveLength(1)
    await work(app)
    await ImportProducts.dispatch('acme')
    expect(db.rows('jobs')).toHaveLength(1)
    expect(log).toEqual(['import acme'])
  })

  test('dispatchAfterResponse() jobs run when the application terminates', async () => {
    const { app } = await makeApp('sync')
    Bus.dispatchAfterResponse(new Step('after the response'))
    expect(log).toEqual([])
    await app.terminate()
    expect(log).toEqual(['after the response'])
  })
})
