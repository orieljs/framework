import {
  CHAIN,
  createPayload,
  decodePayload,
  encodePayload,
  JobClassNotFoundError,
  JobSerializationError,
  MissingModelError,
  restoreJob,
  UNIQUE_LOCK,
} from '@orieljs/queue'
import { Buffer } from 'node:buffer'
import { ClassRegistry } from '@orieljs/support'
import { beforeEach, describe, expect, test } from 'vitest'
import { Episode, Podcast, User } from './support/fixtures'

let registry: ClassRegistry
beforeEach(() => {
  registry = new ClassRegistry()
})

class Address {
  constructor(
    public city: string,
    public zip: string,
  ) {}
  label() {
    return `${this.city} ${this.zip}`
  }
}

let constructed = 0
class ProcessPodcast {
  tries = 3
  backoff = [1, 5]
  timeout = 30
  constructor(
    public podcast: Podcast,
    public options: Record<string, unknown> = {},
  ) {
    constructed++
  }
  async handle() {
    return `processed ${String(this.podcast.getKey())}`
  }
}

describe('createPayload', () => {
  test('builds the Laravel payload fields and registers the job class', async () => {
    const podcast = await Podcast.create({ id: 7, title: 'Oriel' })
    const payload = createPayload(new ProcessPodcast(podcast), registry)

    expect(payload.uuid).toMatch(/^[0-9a-f-]{36}$/)
    expect(payload).toMatchObject({ job: 'ProcessPodcast', displayName: 'ProcessPodcast', attempts: 0, maxTries: 3, backoff: [1, 5], timeout: 30 })
    expect(Math.abs(payload.pushedAt - Date.now())).toBeLessThan(1000)
    expect(registry.resolve('ProcessPodcast')).toBe(ProcessPodcast)
  })

  test('stores models as identifiers, not attributes', async () => {
    const podcast = await Podcast.create({ id: 7, title: 'Oriel' })
    const payload = createPayload(new ProcessPodcast(podcast), registry)
    expect(payload.data.podcast).toEqual({ __oriel: 'model', class: 'Podcast', key: 7 })
  })

  test('keeps an existing registry name', () => {
    class Named {
      handle() {}
    }
    registry.register(Named, 'App.Jobs.Named')
    expect(createPayload(new Named(), registry).job).toBe('App.Jobs.Named')
  })

  test('reads displayName(), a single backoff, retryUntil(), failOnTimeout and deleteWhenMissingModels', () => {
    const until = new Date(Date.now() + 60_000)
    class Custom {
      backoff = 10
      failOnTimeout = true
      static deleteWhenMissingModels = true
      displayName() {
        return 'Custom job'
      }
      retryUntil() {
        return until
      }
      handle() {}
    }
    const payload = createPayload(new Custom(), registry)
    expect(payload).toMatchObject({ displayName: 'Custom job', backoff: [10], retryUntil: until.getTime(), failOnTimeout: true, deleteWhenMissingModels: true })
    expect(payload.maxTries).toBeUndefined()
  })

  test('copies batchId, the chain spec and the unique lock spec', () => {
    class Step {
      constructor(public n: number) {}
      handle() {}
    }
    const first = Object.assign(new Step(1), { batchId: 'batch-1' })
    Object.assign(first, {
      [CHAIN]: { jobs: [new Step(2), new Step(3)], connection: 'redis', queue: 'chains', catch: [new Step(99)] },
      [UNIQUE_LOCK]: { key: 'oriel_unique_job:Step:1', store: 'redis', untilProcessing: false },
    })
    const payload = createPayload(first, registry)
    expect(payload.batchId).toBe('batch-1')
    expect(payload.chain?.map((p) => p.data.n)).toEqual([2, 3])
    expect(payload).toMatchObject({ chainConnection: 'redis', chainQueue: 'chains' })
    expect(payload.chainCatch?.[0]?.data).toEqual({ n: 99 })
    expect(payload.uniqueLock).toEqual({ key: 'oriel_unique_job:Step:1', store: 'redis', untilProcessing: false })
    expect(Object.keys(payload.data)).toEqual(['n', 'batchId'])
  })

  test('rejects functions, symbols, bigints, cycles, unsaved models and plain objects', () => {
    class WithFunction {
      callback = () => 1
      handle() {}
    }
    class WithCycle {
      self: unknown = this
      handle() {}
    }
    class WithBigint {
      n = 1n
      handle() {}
    }
    class WithUnsaved {
      user = new User()
      handle() {}
    }
    expect(() => createPayload(new WithFunction(), registry)).toThrow(JobSerializationError)
    expect(() => createPayload(new WithFunction(), registry)).toThrow('Cannot serialize [WithFunction.callback]')
    expect(() => createPayload(new WithCycle(), registry)).toThrow(/circular reference/)
    expect(() => createPayload(new WithBigint(), registry)).toThrow(/bigint/)
    expect(() => createPayload(new WithUnsaved(), registry)).toThrow(/hasn't been saved/)
    expect(() => createPayload({ handle() {} }, registry)).toThrow(/plain objects/)
  })

  test('a class name collision raises a JobSerializationError suggesting a namespaced registration', () => {
    function defineDup() {
      class Dup {
        handle() {}
      }
      return Dup
    }
    const DupA = defineDup()
    const DupB = defineDup()
    createPayload(new DupA(), registry)
    expect(() => createPayload(new DupB(), registry)).toThrow(JobSerializationError)
    expect(() => createPayload(new DupB(), registry)).toThrow(/Dup/)
  })

  test('queue errors are server errors: reported, rendered as a 500', () => {
    expect(new JobSerializationError('x')).toMatchObject({ kind: 'Server', status: 500 })
  })
})

describe('restoreJob', () => {
  test('restores fields without calling the constructor, and re-fetches models', async () => {
    const podcast = await Podcast.create({ id: 8, title: 'Old title' })
    const payload = createPayload(new ProcessPodcast(podcast, { lang: 'en' }), registry)
    await Podcast.create({ id: 8, title: 'New title' })
    constructed = 0

    const job = await restoreJob<ProcessPodcast>(payload, registry)
    expect(constructed).toBe(0)
    expect(job).toBeInstanceOf(ProcessPodcast)
    expect(job.podcast).toBeInstanceOf(Podcast)
    expect(job.podcast.getAttribute('title')).toBe('New title')
    expect(job.options).toEqual({ lang: 'en' })
    expect(job.tries).toBe(3)
    expect(await job.handle()).toBe('processed 8')
  })

  test('round-trips dates, maps, sets, nested class instances and objects that use the tag key', async () => {
    class Rich {
      when = new Date('2026-09-25T10:00:00.000Z')
      map = new Map<string, unknown>([['a', 1], ['b', new Date('2020-01-01T00:00:00.000Z')]])
      set = new Set([1, 2, 3])
      address = new Address('Pune', '411001')
      tricky = { __oriel: 'date', value: 'not a date' }
      list = [1, 'two', null, { three: 3 }]
      handle() {}
    }
    const job = await restoreJob<Rich>(JSON.parse(encodePayload(createPayload(new Rich(), registry))), registry)
    expect(job.when).toEqual(new Date('2026-09-25T10:00:00.000Z'))
    expect(job.map).toEqual(new Map<string, unknown>([['a', 1], ['b', new Date('2020-01-01T00:00:00.000Z')]]))
    expect(job.set).toEqual(new Set([1, 2, 3]))
    expect(job.address).toBeInstanceOf(Address)
    expect(job.address.label()).toBe('Pune 411001')
    expect(job.tricky).toEqual({ __oriel: 'date', value: 'not a date' })
    expect(job.list).toEqual([1, 'two', null, { three: 3 }])
  })

  test('byte arrays (Uint8Array, Buffer) round-trip as Uint8Array', async () => {
    class WithBytes {
      bytes = new Uint8Array([0, 1, 254, 255])
      text = Buffer.from('hello')
      handle() {}
    }
    const payload = createPayload(new WithBytes(), registry)
    expect(payload.data.bytes).toEqual({ __oriel: 'bytes', value: 'AAH+/w==' })
    const job = await restoreJob<WithBytes>(JSON.parse(encodePayload(payload)), registry)
    expect(job.bytes).toBeInstanceOf(Uint8Array)
    expect([...job.bytes]).toEqual([0, 1, 254, 255])
    expect(Buffer.from(job.text).toString()).toBe('hello')
    expect(registry.has('Uint8Array')).toBe(false)
  })

  test('models are restored without global scopes, so a soft-deleted model still reaches the job', async () => {
    class Publish {
      constructor(public episode: Episode) {}
      handle() {}
    }
    const payload = createPayload(new Publish(await Episode.create({ id: 4 })), registry)
    Episode.trashed.add(4)
    expect(await Episode.find(4)).toBeUndefined()
    const job = await restoreJob<Publish>(payload, registry)
    expect(job.episode).toBeInstanceOf(Episode)
    expect(job.episode.getKey()).toBe(4)
  })

  test('a missing model throws MissingModelError (a ModelNotFound error)', async () => {
    const user = await User.create({ id: 5 })
    const payload = createPayload(Object.assign(new ProcessPodcast(await Podcast.create({ id: 1 })), { user }), registry)
    User.forget(5)
    const error = await restoreJob(payload, registry).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(MissingModelError)
    expect(error).toMatchObject({ kind: 'ModelNotFound', status: 404, model: 'User', ids: [5] })
  })

  test('an unregistered job class throws JobClassNotFoundError', async () => {
    const payload = createPayload(new ProcessPodcast(await Podcast.create({ id: 2 })), registry)
    await expect(restoreJob(payload, new ClassRegistry())).rejects.toThrow(JobClassNotFoundError)
  })
})

describe('encodePayload / decodePayload', () => {
  test('attempts is always the first key, and the payload round-trips', async () => {
    const payload = { ...createPayload(new ProcessPodcast(await Podcast.create({ id: 3 })), registry), attempts: 4 }
    const raw = encodePayload(payload)
    expect(raw.startsWith('{"attempts":4,')).toBe(true)
    expect(decodePayload(raw)).toEqual(payload)
  })

  test('rejects payloads that are not Oriel payloads', () => {
    expect(() => decodePayload('nope')).toThrow(/not JSON/)
    expect(() => decodePayload('{"attempts":0}')).toThrow(/missing "job"/)
  })
})
