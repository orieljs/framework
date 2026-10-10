import { BusDispatcher, ConfigRepository, DatabaseManager, QueueManager as QueueManagerToken, type ShouldQueue } from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import type { Container } from '@orieljs/container'
import { Dispatchable, Dispatcher, isQueueable, Queueable } from '@orieljs/bus'
import { createPayload, QueueManager } from '@orieljs/queue'
import type { ClassRegistry } from '@orieljs/support'
import { beforeEach, describe, expect, test } from 'vitest'
import { FakeDatabaseManager } from '../Queue/support/FakeDatabase'
import { makeContainer } from '../Queue/support/fixtures'

const log: string[] = []
let container: Container
let registry: ClassRegistry
let db: FakeDatabaseManager

/** Laravel's `class SendReport implements ShouldQueue`: the marker is the only thing that says "queue me". */
class SendReport extends Dispatchable implements ShouldQueue {
  readonly shouldQueue = true
  constructor(public to: string) {
    super()
  }
  handle() {
    log.push(`report ${this.to}`)
  }
}

/** Queueable already carries the marker on its prototype, so `implements ShouldQueue` needs no field. */
class PruneFiles extends Queueable implements ShouldQueue {
  constructor(public days: number) {
    super()
  }
  handle() {
    log.push(`prune ${this.days}`)
  }
}

class Calculate extends Dispatchable {
  handle() {
    log.push('calculate')
    return 2
  }
}

beforeEach(() => {
  log.length = 0
  ;({ container, registry } = makeContainer())
  db = new FakeDatabaseManager()
  container.instance(DatabaseManager, db)
  container.instance(
    ConfigRepository,
    new Repository({ queue: { default: 'database', connections: { database: { driver: 'database', queue: 'default' } } } }),
  )
  container.instance(QueueManagerToken, new QueueManager(container))
  container.instance(BusDispatcher, new Dispatcher(container))
})

describe('the ShouldQueue marker', () => {
  test('isQueueable() accepts shouldQueue === true on the instance or its prototype, and nothing else', () => {
    expect(isQueueable(new SendReport('ann'))).toBe(true)
    expect(isQueueable(new PruneFiles(30))).toBe(true)
    expect(isQueueable({ shouldQueue: true, handle() {} })).toBe(true)
    expect(isQueueable(Object.create({ shouldQueue: true }) as object)).toBe(true)
    for (const value of [false, 'true', 1, undefined]) expect(isQueueable({ shouldQueue: value, handle() {} })).toBe(false)
    expect(isQueueable(new Calculate())).toBe(false)
  })

  test("Queueable's marker is a prototype getter: never an own field, never in the payload", () => {
    const job = new PruneFiles(30)
    expect(job.shouldQueue).toBe(true)
    expect(Object.hasOwn(job, 'shouldQueue')).toBe(false)
    expect(Object.keys(job)).toEqual(['days'])
    expect(createPayload(job, registry).data).toEqual({ days: 30 })
  })

  test('dispatch() pushes a job that only implements ShouldQueue onto the queue instead of running it', async () => {
    await container.run(() => container.make(BusDispatcher).dispatch(new SendReport('ann')))
    expect(log).toEqual([])
    expect(db.rows('jobs')).toHaveLength(1)
    expect(JSON.parse(String(db.rows('jobs')[0]!.payload)).displayName).toBe('SendReport')
  })

  test('dispatch() still runs a plain Dispatchable now', async () => {
    expect(await container.run(() => container.make(BusDispatcher).dispatch(new Calculate()))).toBe(2)
    expect(db.rows('jobs')).toHaveLength(0)
  })
})
