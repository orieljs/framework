import { randomUUID } from 'node:crypto'
import { DatabaseManager, ExceptionHandler, FailedJobProvider } from '@orieljs/contracts'
import type { Container } from '@orieljs/container'
import { DatabaseFailedJobProvider, DatabaseQueue, makeRedisClient, RedisQueue } from '@orieljs/queue'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { FakeDatabaseManager } from './support/FakeDatabase'
import { makeContainer } from './support/fixtures'

class Greet {
  constructor(public name: string) {}
  handle() {}
}

let container: Container
let db: FakeDatabaseManager
let failed: DatabaseFailedJobProvider
let reported: unknown[]

beforeEach(() => {
  ;({ container } = makeContainer())
  db = new FakeDatabaseManager()
  failed = new DatabaseFailedJobProvider(() => db.connection(), 'failed_jobs')
  reported = []
  container.instance(DatabaseManager, db)
  container.instance(FailedJobProvider, failed)
  container.instance(ExceptionHandler, { report: async (error: unknown) => void reported.push(error) } as unknown as ExceptionHandler)
})

const expectFailedOnce = async () => {
  const rows = await failed.all()
  expect(rows).toHaveLength(1)
  expect(JSON.stringify(rows[0])).toContain('{not json')
  expect(JSON.stringify(rows[0])).toContain('CorruptPayload')
  expect(reported).toHaveLength(1)
}

const throwingProvider = () => {
  container.instance(FailedJobProvider, {
    log: async () => {
      throw new Error('failed_jobs unavailable')
    },
  } as unknown as FailedJobProvider)
}

describe('database queue', () => {
  const makeQueue = () => new DatabaseQueue(container, () => db.connection(), { table: 'jobs' }).setConnectionName('database')
  const insertRaw = async (payload: string) => {
    const now = Math.floor(Date.now() / 1000)
    await db.connection().table('jobs').insert({ queue: 'default', payload, attempts: 0, reserved_at: null, available_at: now, created_at: now })
  }

  test('consecutive corrupt rows are all failed, then the good job is popped', async () => {
    const queue = makeQueue()
    for (const raw of ['{not json', '{not json', '{not json', '{not json']) await insertRaw(raw)
    await queue.push(new Greet('ok'))
    expect((await queue.pop('default'))?.payload().displayName).toBe('Greet')
    expect(await failed.all()).toHaveLength(4)
    expect(reported).toHaveLength(4)
  })

  test('when the failed-job provider throws, pop() throws, the row stays and the error is still reported', async () => {
    const queue = makeQueue()
    throwingProvider()
    await insertRaw('{not json')
    await expect(queue.pop('default')).rejects.toThrow('failed_jobs unavailable')
    expect(await db.connection().table('jobs').count()).toBe(1)
    expect(reported).toHaveLength(1)
  })

  test('with no failed-job provider bound the row is reported and deleted', async () => {
    const bare = makeContainer().container
    bare.instance(ExceptionHandler, { report: async (error: unknown) => void reported.push(error) } as unknown as ExceptionHandler)
    const queue = new DatabaseQueue(bare, () => db.connection(), { table: 'jobs' }).setConnectionName('database')
    await insertRaw('{not json')
    expect(await queue.pop('default')).toBeUndefined()
    expect(await db.connection().table('jobs').count()).toBe(0)
    expect(reported).toHaveLength(1)
  })

  test('an undecodable row is moved to failed_jobs and the next job is popped', async () => {
    const queue = new DatabaseQueue(container, () => db.connection(), { table: 'jobs' }).setConnectionName('database')
    const now = Math.floor(Date.now() / 1000)
    await db.connection().table('jobs').insert({ queue: 'default', payload: '{not json', attempts: 0, reserved_at: null, available_at: now, created_at: now })
    await queue.push(new Greet('ok'))
    const job = await queue.pop('default')
    expect(job?.payload().displayName).toBe('Greet')
    expect(await db.connection().table('jobs').count()).toBe(1)
    await expectFailedOnce()
  })

  test('a corrupt row alone yields undefined and leaves nothing behind', async () => {
    const queue = new DatabaseQueue(container, () => db.connection(), { table: 'jobs' }).setConnectionName('database')
    const now = Math.floor(Date.now() / 1000)
    await db.connection().table('jobs').insert({ queue: 'default', payload: '{not json', attempts: 0, reserved_at: null, available_at: now, created_at: now })
    expect(await queue.pop('default')).toBeUndefined()
    expect(await db.connection().table('jobs').count()).toBe(0)
    await expectFailedOnce()
  })
})

describe.skipIf(!process.env.REDIS_URL)('redis queue', () => {
  let redis: Awaited<ReturnType<typeof makeRedisClient>>
  beforeAll(async () => {
    redis = await makeRedisClient({ url: process.env.REDIS_URL })
  })
  afterAll(async () => {
    await redis.quit()
  })

  let queue: RedisQueue
  let name: string
  beforeEach(() => {
    name = `oriel-corrupt-${randomUUID()}`
    queue = new RedisQueue(container, () => redis, { queue: name }).setConnectionName('redis')
  })
  afterEach(async () => {
    await queue.clear()
  })

  test('an undecodable entry is moved to failed_jobs and the next job is popped', async () => {
    await (await queue.redis()).rpush(queue.key(), '{not json')
    await queue.push(new Greet('ok'))
    const job = await queue.pop()
    expect(job?.payload().displayName).toBe('Greet')
    expect(await (await queue.redis()).zcard(`${queue.key()}:reserved`)).toBe(1)
    await expectFailedOnce()
  })

  test('consecutive corrupt entries are all failed, then the good job is popped', async () => {
    await (await queue.redis()).rpush(queue.key(), '{not json', '{not json')
    await queue.push(new Greet('ok'))
    expect((await queue.pop())?.payload().displayName).toBe('Greet')
    expect(await failed.all()).toHaveLength(2)
  })

  test('when the failed-job provider throws, pop() throws and the entry stays reserved', async () => {
    throwingProvider()
    await (await queue.redis()).rpush(queue.key(), '{not json')
    await expect(queue.pop()).rejects.toThrow('failed_jobs unavailable')
    expect(await (await queue.redis()).zcard(`${queue.key()}:reserved`)).toBe(1)
    expect(reported).toHaveLength(1)
  })

  test('with no failed-job provider bound the entry is reported and removed', async () => {
    const bare = makeContainer().container
    bare.instance(ExceptionHandler, { report: async (error: unknown) => void reported.push(error) } as unknown as ExceptionHandler)
    const bareQueue = new RedisQueue(bare, () => redis, { queue: name }).setConnectionName('redis')
    await (await bareQueue.redis()).rpush(bareQueue.key(), '{not json')
    expect(await bareQueue.pop()).toBeUndefined()
    expect(await (await bareQueue.redis()).zcard(`${bareQueue.key()}:reserved`)).toBe(0)
    expect(reported).toHaveLength(1)
  })
})
