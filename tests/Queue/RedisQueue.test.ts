import { randomUUID } from 'node:crypto'
import { ConfigRepository, QueueManager as QueueManagerToken } from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import type { Container } from '@orieljs/container'
import { makeRedisClient, QueueManager, RedisJob, RedisQueue, resolveRedisConfig } from '@orieljs/queue'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { makeContainer } from './support/fixtures'

const log: string[] = []
// Tests can't import ioredis directly (it's a dependency of @orieljs/queue, not of the workspace root).
type Redis = Awaited<ReturnType<typeof makeRedisClient>>

class Greet {
  constructor(public name: string) {}
  handle() {
    log.push(`hello ${this.name}`)
  }
}

class Shapes {
  empty: unknown[] = []
  nothing = {}
  nested = { list: [] as unknown[], map: {} }
  handle() {}
}

describe('resolveRedisConfig()', () => {
  const app = new Repository({
    database: { redis: { client: 'ioredis', default: { host: 'redis.internal', port: 6380, db: 0 }, queue: { url: 'redis://queue-host:6379/3' } } },
  })

  test('an inline url wins', () => {
    expect(resolveRedisConfig({ driver: 'redis', connection: 'queue', url: 'redis://inline' }, app)).toMatchObject({ url: 'redis://inline' })
  })

  test('otherwise database.redis.<connection>, "default" when unset; inline options only when the entry is missing', () => {
    expect(resolveRedisConfig({ driver: 'redis', connection: 'queue' }, app)).toEqual({ url: 'redis://queue-host:6379/3' })
    expect(resolveRedisConfig({ driver: 'redis' }, app)).toEqual({ host: 'redis.internal', port: 6380, db: 0 })
    expect(resolveRedisConfig({ driver: 'redis', connection: 'missing', host: 'inline' }, app)).toEqual({ driver: 'redis', connection: 'missing', host: 'inline' })
  })
})

describe.skipIf(!process.env.REDIS_URL)('redis driver', () => {
  let redis: Redis
  let container: Container
  let queue: RedisQueue
  let name: string
  let now: number

  const travel = (seconds: number) => {
    now += seconds * 1000
  }

  beforeAll(async () => {
    redis = await makeRedisClient({ url: process.env.REDIS_URL })
  })
  afterAll(async () => {
    await redis.quit()
  })

  beforeEach(() => {
    log.length = 0
    now = Date.UTC(2026, 8, 25, 10, 0, 0)
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    ;({ container } = makeContainer())
    name = `oriel-test-${randomUUID()}`
    queue = new RedisQueue(container, () => redis, { queue: name, retryAfter: 90 }).setConnectionName('redis')
  })
  afterEach(async () => {
    vi.restoreAllMocks()
    await queue.clear()
  })

  test('push() appends the payload (attempts first) and a notify entry', async () => {
    const id = await queue.push(new Greet('Ada'))
    const [raw] = await redis.lrange(`queues:${name}`, 0, -1)
    expect(raw!.startsWith('{"attempts":0,')).toBe(true)
    expect(JSON.parse(raw!)).toMatchObject({ uuid: id, job: 'Greet', data: { name: 'Ada' } })
    expect(await redis.llen(`queues:${name}:notify`)).toBe(1)
    expect(await queue.size()).toBe(1)
  })

  test('pop() reserves the job until retry_after and counts the attempt', async () => {
    await queue.push(new Greet('first'))
    await queue.push(new Greet('second'))
    const job = (await queue.pop()) as RedisJob
    expect(job).toBeInstanceOf(RedisJob)
    expect(job.attempts()).toBe(1)
    expect(job.payload().data).toEqual({ name: 'first' })
    expect(job.getRawBody().startsWith('{"attempts":0,')).toBe(true)
    expect(await redis.zscore(`queues:${name}:reserved`, job.getReservedJob())).toBe(String(now / 1000 + 90))
    expect(await redis.llen(`queues:${name}:notify`)).toBe(1)
    expect(await queue.size()).toBe(2)
  })

  test('payloads with empty arrays and objects survive a reservation byte for byte', async () => {
    await queue.push(new Shapes())
    const job = (await queue.pop()) as RedisJob
    expect(job.getReservedJob()).toBe(job.getRawBody().replace('{"attempts":0,', '{"attempts":1,'))
    expect(job.payload().data).toEqual({ empty: [], nothing: {}, nested: { list: [], map: {} } })
  })

  test('fire() runs the job and removes the reservation', async () => {
    await queue.push(new Greet('Grace'))
    const job = (await queue.pop()) as RedisJob
    await job.fire()
    expect(log).toEqual(['hello Grace'])
    expect(await queue.size()).toBe(0)
  })

  test('later() and release() go through the delayed set', async () => {
    await queue.later(30, new Greet('later'))
    expect(await queue.pop()).toBeUndefined()
    travel(30)
    const job = (await queue.pop()) as RedisJob
    expect(job.payload().data).toEqual({ name: 'later' })

    await job.release(10)
    expect(await redis.zcard(`queues:${name}:reserved`)).toBe(0)
    expect(await redis.zcard(`queues:${name}:delayed`)).toBe(1)
    travel(9)
    expect(await queue.pop()).toBeUndefined()
    travel(1)
    expect((await queue.pop())?.attempts()).toBe(2)
  })

  test('a reservation older than retry_after is handed out again', async () => {
    await queue.push(new Greet('lost'))
    await queue.pop()
    travel(89)
    expect(await queue.pop()).toBeUndefined()
    travel(1)
    expect((await queue.pop())?.attempts()).toBe(2)
  })

  test('concurrent pops never hand out the same job twice', async () => {
    await queue.push(new Greet('only'))
    const results = await Promise.all([queue.pop(), queue.pop(), queue.pop()])
    expect(results.filter(Boolean)).toHaveLength(1)
  })

  test('clear() empties the list and both sets', async () => {
    await queue.push(new Greet('a'))
    await queue.later(60, new Greet('b'))
    await queue.push(new Greet('c'))
    await queue.pop()
    expect(await queue.clear()).toBe(3)
    expect(await queue.size()).toBe(0)
    expect(await redis.exists(`queues:${name}:notify`)).toBe(0)
  })

  test('the redis driver is registered on the QueueManager and connects through database.redis', async () => {
    container.instance(
      ConfigRepository,
      new Repository({
        database: { redis: { default: { url: process.env.REDIS_URL } } },
        queue: { default: 'redis', connections: { redis: { driver: 'redis', connection: 'default', queue: name, retry_after: 90 } } },
      }),
    )
    const manager = new QueueManager(container)
    container.instance(QueueManagerToken, manager)
    await manager.push(new Greet('managed'))
    expect(await manager.size()).toBe(1)
    await (await manager.pop())!.delete()
    expect(await manager.size()).toBe(0)
    await manager.disconnectAll()
  })
})
