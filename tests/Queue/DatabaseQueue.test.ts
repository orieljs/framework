import { ConfigRepository, DatabaseManager, QueueManager as QueueManagerToken } from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import type { Container } from '@orieljs/container'
import { DatabaseJob, DatabaseQueue, QueueManager } from '@orieljs/queue'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { FakeDatabaseManager } from './support/FakeDatabase'
import { makeContainer } from './support/fixtures'

const log: string[] = []
let container: Container
let db: FakeDatabaseManager
let queue: DatabaseQueue
let now: number

class Greet {
  constructor(public name: string) {}
  handle() {
    log.push(`hello ${this.name}`)
  }
}

const travel = (seconds: number) => {
  now += seconds * 1000
}

beforeEach(() => {
  log.length = 0
  now = Date.UTC(2026, 8, 25, 10, 0, 0)
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  ;({ container } = makeContainer())
  db = new FakeDatabaseManager()
  queue = new DatabaseQueue(container, () => db.connection(), { table: 'jobs', queue: 'default', retryAfter: 90 }).setConnectionName('database')
})
afterEach(() => {
  vi.restoreAllMocks()
})

const seconds = () => Math.floor(now / 1000)

describe('pushing', () => {
  test('push() inserts a row with Laravel\'s columns and returns its id', async () => {
    const id = await queue.push(new Greet('Ada'))
    expect(id).toBe('1')
    const [row] = db.rows('jobs')
    expect(row).toMatchObject({ id: 1, queue: 'default', attempts: 0, reserved_at: null, available_at: seconds(), created_at: seconds() })
    expect(String(row!.payload).startsWith('{"attempts":0,')).toBe(true)
    expect(JSON.parse(String(row!.payload))).toMatchObject({ job: 'Greet', displayName: 'Greet', data: { name: 'Ada' } })
  })

  test('later() makes the job available after the delay', async () => {
    await queue.later(30, new Greet('Later'))
    expect(db.rows('jobs')[0]!.available_at).toBe(seconds() + 30)
    expect(await queue.pop()).toBeUndefined()
    travel(30)
    expect(await queue.pop()).toBeInstanceOf(DatabaseJob)
  })

  test('size() and clear() work per queue', async () => {
    await queue.push(new Greet('a'))
    await queue.push(new Greet('b'), 'emails')
    await queue.push(Object.assign(new Greet('c'), { queue: 'emails' }))
    expect(await queue.size()).toBe(1)
    expect(await queue.size('emails')).toBe(2)
    expect(await queue.clear('emails')).toBe(2)
    expect(await queue.size('emails')).toBe(0)
    expect(await queue.size()).toBe(1)
  })
})

describe('popping', () => {
  test('pop() reserves the oldest available job and increments its attempts', async () => {
    await queue.push(new Greet('first'))
    await queue.push(new Greet('second'))
    const job = (await queue.pop()) as DatabaseJob
    expect(job.getJobId()).toBe('1')
    expect(job.attempts()).toBe(1)
    expect(job.payload().attempts).toBe(1)
    expect(job.getQueue()).toBe('default')
    expect(job.getConnectionName()).toBe('database')
    expect(db.rows('jobs')[0]).toMatchObject({ reserved_at: seconds(), attempts: 1 })
    expect(db.locksTaken).toBeGreaterThan(0)
  })

  test('two workers popping at once never reserve the same job', async () => {
    await queue.push(new Greet('only'))
    const results = await Promise.all([queue.pop(), queue.pop(), queue.pop()])
    expect(results.filter(Boolean)).toHaveLength(1)
    expect(db.rows('jobs')[0]!.attempts).toBe(1)
  })

  test('a reservation older than retry_after is handed out again', async () => {
    await queue.push(new Greet('lost'))
    await queue.pop()
    travel(89)
    expect(await queue.pop()).toBeUndefined()
    travel(1)
    const again = await queue.pop()
    expect(again?.attempts()).toBe(2)
  })

  test('fire() runs the job and deletes its row', async () => {
    await queue.push(new Greet('Grace'))
    const job = (await queue.pop()) as DatabaseJob
    await job.fire()
    expect(log).toEqual(['hello Grace'])
    expect(db.rows('jobs')).toEqual([])
  })

  test('release() re-inserts the job with its attempts, after the delay', async () => {
    await queue.push(new Greet('retry'))
    const job = (await queue.pop()) as DatabaseJob
    await job.release(10)
    expect(job.isReleased()).toBe(true)
    const rows = db.rows('jobs')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ id: 2, attempts: 1, reserved_at: null, available_at: seconds() + 10 })
    travel(10)
    expect((await queue.pop())?.attempts()).toBe(2)
  })
})

test('the database driver is registered on the QueueManager and uses the configured DB connection', async () => {
  container.instance(DatabaseManager, db)
  container.instance(
    ConfigRepository,
    new Repository({ queue: { default: 'database', connections: { database: { driver: 'database', connection: 'queue_db', table: 'jobs', queue: 'work', retry_after: 90 } } } }),
  )
  const manager = new QueueManager(container)
  container.instance(QueueManagerToken, manager)
  await manager.push(new Greet('managed'))
  expect(db.rows('jobs')[0]!.queue).toBe('work')
  expect(db.connectionsUsed).toContain('queue_db')
  expect(await manager.size('work')).toBe(1)
})

test('an empty connection name falls back to the default DB connection', async () => {
  container.instance(DatabaseManager, db)
  container.instance(
    ConfigRepository,
    new Repository({ queue: { default: 'database', connections: { database: { driver: 'database', connection: '', table: 'jobs', queue: 'work', retry_after: 90 } } } }),
  )
  const manager = new QueueManager(container)
  container.instance(QueueManagerToken, manager)
  await manager.push(new Greet('managed'))
  expect(db.connectionsUsed).toContain(undefined)
  expect(db.connectionsUsed).not.toContain('')
})
