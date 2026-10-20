import { createHash } from 'node:crypto'
import {
  BusDispatcher as BusDispatcherToken,
  NotificationDispatcher as NotificationDispatcherToken,
  type BusDispatcher,
  type Job,
  type Notifiable,
  type Notification,
  type NotificationDispatcher,
} from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { SendQueuedNotifications, SHOULD_QUEUE } from '@orieljs/notifications'
import { afterEach, describe, expect, test, vi } from 'vitest'

afterEach(() => Container.setInstance(undefined))

test('handle() calls NotificationDispatcher.sendNow() with the stored notifiables/notification/channels', async () => {
  const sendNow = vi.fn().mockResolvedValue(undefined)
  const container = new Container()
  container.instance(NotificationDispatcherToken, { sendNow } as unknown as NotificationDispatcher)
  Container.setInstance(container)

  const notifiables: Notifiable[] = [{ routeNotificationFor: () => 'ann@example.com' }]
  const notification: Notification = { via: () => ['mail'] }
  const job = new SendQueuedNotifications(notifiables, notification, ['mail'])
  await job.handle()

  expect(sendNow).toHaveBeenCalledWith(notifiables, notification, ['mail'])
})

test('delay defaults to undefined and is settable (Dispatcher does not set it; a future .later() would)', () => {
  const job = new SendQueuedNotifications([], { via: () => [] })
  expect(job.delay).toBeUndefined()
  job.delay = 10
  expect(job.delay).toBe(10)
})

test('carries SHOULD_QUEUE on its own prototype, so BusDispatcher.dispatch() actually enqueues it', () => {
  const job = new SendQueuedNotifications([], { via: () => [] }) as unknown as Record<PropertyKey, unknown>
  expect(job[SHOULD_QUEUE]).toBe(true)
})

test('a protocol-faithful fake BusDispatcher defers it instead of running it inline', async () => {
  const sendNow = vi.fn().mockResolvedValue(undefined)
  const container = new Container()
  container.instance(NotificationDispatcherToken, { sendNow } as unknown as NotificationDispatcher)
  const dispatched: Job[] = []
  const dispatcher: BusDispatcher = {
    dispatch: async (job: Job) => {
      const record = job as unknown as Record<PropertyKey, unknown>
      if (record[SHOULD_QUEUE] === true) {
        dispatched.push(job)
        return undefined
      }
      return job.handle()
    },
  } as unknown as BusDispatcher
  container.instance(BusDispatcherToken, dispatcher)
  Container.setInstance(container)

  const job = new SendQueuedNotifications([], { via: () => [] })
  await container.make(BusDispatcherToken).dispatch(job)

  expect(dispatched).toEqual([job])
  expect(sendNow).not.toHaveBeenCalled() // deferred, not run inline — proves the marker actually worked
})

test('copies connection/queue/delay/tries/backoff/timeout/failOnTimeout/deleteWhenMissingModels from the notification, when set, so Queue honours them', () => {
  const notification: Notification = Object.assign(
    { via: () => ['mail'] },
    { connection: 'redis', queue: 'notifications', delay: 60, tries: 5, backoff: [10, 30], timeout: 20, failOnTimeout: true, deleteWhenMissingModels: true },
  )
  const job = new SendQueuedNotifications([], notification) as unknown as Record<PropertyKey, unknown>
  expect(job.connection).toBe('redis')
  expect(job.queue).toBe('notifications')
  expect(job.delay).toBe(60)
  expect(job.tries).toBe(5)
  expect(job.backoff).toEqual([10, 30])
  expect(job.timeout).toBe(20)
  expect(job.failOnTimeout).toBe(true)
  expect(job.deleteWhenMissingModels).toBe(true)
})

test('a plain notification with none of those fields leaves them unset on the job', () => {
  const job = new SendQueuedNotifications([], { via: () => [] }) as unknown as Record<PropertyKey, unknown>
  expect('connection' in job).toBe(false)
  expect('queue' in job).toBe(false)
  expect('delay' in job).toBe(false)
  expect('tries' in job).toBe(false)
  expect('failOnTimeout' in job).toBe(false)
  expect('deleteWhenMissingModels' in job).toBe(false)
})

class InvoicePaid {
  failures: unknown[] = []
  via() {
    return ['mail']
  }
  async failed(error: unknown) {
    this.failures.push(error)
  }
  retryUntil() {
    return new Date('2030-01-01T00:00:00Z')
  }
  middleware() {
    return ['throttle']
  }
}

test('failed() forwards the error to the notification', async () => {
  const notification = new InvoicePaid()
  const error = new Error('mail down')
  await new SendQueuedNotifications([], notification).failed(error)
  expect(notification.failures).toEqual([error])
})

test('failed() does nothing when the notification has no failed()', async () => {
  await expect(new SendQueuedNotifications([], { via: () => [] }).failed(new Error('x'))).resolves.toBeUndefined()
})

test("displayName() is the notification's class name, so queue:failed shows it instead of the wrapper", () => {
  expect(new SendQueuedNotifications([], new InvoicePaid()).displayName()).toBe('InvoicePaid')
})

test("retryUntil() and middleware() return the notification's values, or nothing when it has none", () => {
  const job = new SendQueuedNotifications([], new InvoicePaid())
  expect(job.retryUntil()).toEqual(new Date('2030-01-01T00:00:00Z'))
  expect(job.middleware()).toEqual(['throttle'])

  const plain = new SendQueuedNotifications([], { via: () => [] })
  expect(plain.retryUntil()).toBeUndefined()
  expect(plain.middleware()).toEqual([])
})

describe('the uniqueness of the notification (Bus\'s Symbol.for(\'oriel:bus.unique\'))', () => {
  const UNIQUE = Symbol.for('oriel:bus.unique')
  const specOf = (job: SendQueuedNotifications) => (job as unknown as Record<symbol, unknown>)[UNIQUE]

  class InvoicePaid implements Notification {
    constructor(readonly invoice: number) {}
    via() {
      return ['mail', 'database']
    }
    uniqueId() {
      return this.invoice
    }
  }
  /** A model notifiable: its morph class and key name it. */
  class Member implements Notifiable {
    constructor(readonly id: number) {}
    getKey() {
      return this.id
    }
    getMorphClass() {
      return 'App.Member'
    }
    routeNotificationFor() {
      return `member${this.id}@example.com`
    }
  }
  const anonymous: Notifiable = { routeNotificationFor: (channel: string) => (channel === 'mail' ? 'ann@example.com' : { phone: '+44' }) }

  test('the id names the notification\'s uniqueId(), the channel and the notifiable (a route by its sha1), so no recipient drops another', () => {
    const sha1 = (text: string) => createHash('sha1').update(text).digest('hex')
    expect(specOf(new SendQueuedNotifications([new Member(3)], new InvoicePaid(7), ['mail']))).toEqual({ name: 'InvoicePaid', id: '7:mail:App.Member:3' })
    expect(specOf(new SendQueuedNotifications([anonymous], new InvoicePaid(7), ['mail']))).toEqual({ name: 'InvoicePaid', id: `7:mail:${sha1('ann@example.com')}` })
    expect(specOf(new SendQueuedNotifications([anonymous], new InvoicePaid(7), ['sms']))).toEqual({ name: 'InvoicePaid', id: `7:sms:${sha1('{"phone":"+44"}')}` })
  })

  test('uniqueFor, uniqueUntilProcessing and uniqueVia() are read at dispatch; none of them means not unique', () => {
    const tuned = Object.assign(new InvoicePaid(1), { uniqueFor: 600, uniqueUntilProcessing: true, uniqueVia: () => 'redis' })
    expect(specOf(new SendQueuedNotifications([new Member(1)], tuned, ['mail']))).toEqual({
      name: 'InvoicePaid',
      id: '1:mail:App.Member:1',
      for: 600,
      untilProcessing: true,
      via: 'redis',
    })
    expect(specOf(new SendQueuedNotifications([new Member(1)], { via: () => ['mail'] }, ['mail']))).toBeUndefined()
  })
})
