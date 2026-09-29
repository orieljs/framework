import { ConfigRepository, FailedJobProvider, QueueManager as QueueManagerToken, type Queue, type QueuePayload } from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import type { Container } from '@orieljs/container'
import { NullQueue, QueueManager, SyncQueue, UnknownQueueConnectionError, UnknownQueueDriverError } from '@orieljs/queue'
import { beforeEach, describe, expect, test } from 'vitest'
import { makeContainer } from './support/fixtures'

const log: string[] = []
let container: Container
let manager: QueueManager
let failed: Array<{ connection: string; queue: string; payload: QueuePayload }>

class Greet {
  constructor(public name: string) {}
  handle() {
    log.push(`hello ${this.name}`)
    return 'ignored'
  }
}

class Explode {
  handle() {
    throw new Error('kaboom')
  }
  failed(error: unknown) {
    log.push(`failed: ${(error as Error).message}`)
  }
}

beforeEach(() => {
  log.length = 0
  ;({ container } = makeContainer())
  container.instance(
    ConfigRepository,
    new Repository({
      queue: {
        default: 'sync',
        connections: { sync: { driver: 'sync' }, null: { driver: 'null' }, other: { driver: 'sync', queue: 'emails' }, broken: { driver: 'nope' } },
      },
    }),
  )
  failed = []
  container.instance(FailedJobProvider, {
    log: async (connection: string, queue: string, payload: QueuePayload) => {
      failed.push({ connection, queue, payload })
      return payload.uuid
    },
    all: async () => [],
    find: async () => undefined,
    forget: async () => false,
    flush: async () => {},
  })
  manager = new QueueManager(container)
  container.instance(QueueManagerToken, manager)
})

describe('sync connection', () => {
  test('push() runs the job immediately and returns the payload uuid', async () => {
    const id = await manager.push(new Greet('Ada'))
    expect(log).toEqual(['hello Ada'])
    expect(id).toMatch(/^[0-9a-f-]{36}$/)
  })

  test('later() runs immediately too (sync ignores delays)', async () => {
    await manager.later(60, new Greet('Grace'))
    expect(log).toEqual(['hello Grace'])
  })

  test('a failing job is stored as failed, calls failed() and rethrows to the caller', async () => {
    await expect(manager.connection('other').push(new Explode())).rejects.toThrow('kaboom')
    expect(log).toEqual(['failed: kaboom'])
    expect(failed).toHaveLength(1)
    expect(failed[0]).toMatchObject({ connection: 'other', queue: 'emails' })
    expect(failed[0]!.payload.job).toBe('Explode')
  })

  test('the queue name is the argument, else the job queue, else the connection default', async () => {
    const queues: string[] = []
    container.instance(FailedJobProvider, {
      log: async (_c: string, queue: string) => {
        queues.push(queue)
        return ''
      },
      all: async () => [],
      find: async () => undefined,
      forget: async () => false,
      flush: async () => {},
    })
    const other = manager.connection('other')
    await other.push(new Explode(), 'high').catch(() => {})
    await other.push(Object.assign(new Explode(), { queue: 'jobs' })).catch(() => {})
    await other.push(new Explode()).catch(() => {})
    expect(queues).toEqual(['high', 'jobs', 'emails'])
  })

  test('size, pop and clear are empty', async () => {
    expect(await manager.size()).toBe(0)
    expect(await manager.pop()).toBeUndefined()
    expect(await manager.clear()).toBe(0)
  })
})

describe('connections', () => {
  test('are built from config once, and know their name', () => {
    const sync = manager.connection()
    expect(sync).toBeInstanceOf(SyncQueue)
    expect(manager.connection('sync')).toBe(sync)
    expect((sync as SyncQueue).getConnectionName()).toBe('sync')
    expect(manager.connected('sync')).toBe(true)
    expect(manager.connection('null')).toBeInstanceOf(NullQueue)
  })

  test('the null driver discards jobs', async () => {
    expect(await manager.connection('null').push(new Greet('nobody'))).toBe('')
    expect(log).toEqual([])
  })

  test('unknown connections and drivers throw Laravel\'s messages', () => {
    expect(() => manager.connection('missing')).toThrow(UnknownQueueConnectionError)
    expect(() => manager.connection('missing')).toThrow('The [missing] queue connection has not been configured.')
    expect(() => manager.connection('broken')).toThrow(UnknownQueueDriverError)
    expect(() => manager.connection('broken')).toThrow('No connector for [nope].')
  })

  test('extend() adds a driver, and setDefaultDriver() switches the default', async () => {
    const pushed: string[] = []
    const custom = { push: async (job: Greet) => (pushed.push(job.name), 'id-1') } as unknown as Queue
    manager.extend('custom', () => custom)
    container.make(ConfigRepository).set('queue.connections.mine', { driver: 'custom' })
    manager.setDefaultDriver('mine')
    expect(manager.getDefaultDriver()).toBe('mine')
    expect(await manager.push(new Greet('Linus'))).toBe('id-1')
    expect(pushed).toEqual(['Linus'])
  })

  test('disconnect() forgets the connection', async () => {
    const first = manager.connection('sync')
    await manager.disconnect('sync')
    expect(manager.connected('sync')).toBe(false)
    expect(manager.connection('sync')).not.toBe(first)
  })
})
