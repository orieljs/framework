import { Collection } from '@orieljs/collections'
import {
  BusDispatcher as BusDispatcherToken,
  DatabaseManager as DatabaseManagerToken,
  NotificationDispatcher as NotificationDispatcherToken,
  type BusDispatcher,
  type Job,
  type Notifiable,
  type Notification,
} from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import {
  AnonymousNotifiable,
  DatabaseNotificationChannel,
  Dispatcher,
  Notification as NotificationBase,
  NotificationQueueUnavailableError,
  SendQueuedNotifications,
  SHOULD_QUEUE,
  UnknownNotificationChannelError,
} from '@orieljs/notifications'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { FakeDatabaseManager } from './support/FakeDatabase'

afterEach(() => Container.setInstance(undefined))

/**
 * A protocol-faithful fake: real `BusDispatcher.dispatch(job)` "Queues it when the job is queueable... otherwise
 * runs it now" — it re-decides on the job it's actually handed. This fake only records (defers) a job carrying
 * SHOULD_QUEUE; anything else it runs immediately, exactly like the real dispatcher would.
 */
function fakeBus(): { container: Container; dispatch: ReturnType<typeof vi.fn>; dispatched: Job[] } {
  const dispatched: Job[] = []
  const dispatch = vi.fn(async (job: Job) => {
    const record = job as unknown as Record<PropertyKey, unknown>
    if (record[SHOULD_QUEUE] === true) {
      dispatched.push(job)
      return undefined
    }
    return job.handle()
  })
  const container = new Container()
  container.instance(BusDispatcherToken, { dispatch } as unknown as BusDispatcher)
  return { container, dispatch, dispatched }
}

const ann: Notifiable = { routeNotificationFor: () => 'ann@example.com' }
const bob: Notifiable = { routeNotificationFor: () => 'bob@example.com' }

describe('sendNow', () => {
  test('calls via() per notifiable and sends through the resolved channel(s)', async () => {
    const calls: Array<[Notifiable, Notification]> = []
    const dispatcher = new Dispatcher(new Container())
    dispatcher.extend('mail', () => ({ send: async (n, notif) => void calls.push([n, notif]) }))
    const notification: Notification = { via: () => ['mail'] }
    await dispatcher.sendNow([ann, bob], notification)
    expect(calls.map(([n]) => n)).toEqual([ann, bob])
    for (const [, sent] of calls) expect(sent.via).toBe(notification.via)
  })

  test('sends each notifiable its own copy with a fresh id, leaving the caller instance untouched', async () => {
    const sent: Array<[Notifiable, Notification]> = []
    const dispatcher = new Dispatcher(new Container())
    dispatcher.extend('mail', () => ({ send: async (n, notif) => void sent.push([n, notif]) }))
    dispatcher.extend('database', () => ({ send: async (n, notif) => void sent.push([n, notif]) }))
    class InvoicePaid {
      id?: string
      amount = 42
      via() {
        return ['mail', 'database']
      }
    }
    const notification = new InvoicePaid()
    await dispatcher.sendNow([ann, bob], notification)

    expect(notification.id).toBeUndefined()
    expect(sent).toHaveLength(4)
    for (const [, copy] of sent) {
      expect(copy).not.toBe(notification)
      expect(copy).toBeInstanceOf(InvoicePaid)
      expect((copy as InvoicePaid).amount).toBe(42)
      expect(copy.id).toMatch(/^[0-9a-f-]{36}$/)
    }
    // Every channel of one notifiable shares that notifiable's id; the two notifiables differ.
    expect(sent[0]![1].id).toBe(sent[1]![1].id)
    expect(sent[2]![1].id).toBe(sent[3]![1].id)
    expect(sent[0]![1].id).not.toBe(sent[2]![1].id)
  })

  test('reusing one notification instance across sends gives each send a new id', async () => {
    const ids: Array<string | undefined> = []
    const dispatcher = new Dispatcher(new Container())
    dispatcher.extend('mail', () => ({ send: async (_n, notif) => void ids.push(notif.id) }))
    const notification: Notification = { via: () => ['mail'] }
    await dispatcher.sendNow(ann, notification)
    await dispatcher.sendNow(ann, notification)
    expect(ids).toHaveLength(2)
    expect(ids[0]).toBeDefined()
    expect(ids[0]).not.toBe(ids[1])
  })

  test('a caller-preset id is kept', async () => {
    const ids: Array<string | undefined> = []
    const dispatcher = new Dispatcher(new Container())
    dispatcher.extend('mail', () => ({ send: async (_n, notif) => void ids.push(notif.id) }))
    await dispatcher.sendNow([ann, bob], { id: 'preset-id', via: () => ['mail'] })
    expect(ids).toEqual(['preset-id', 'preset-id'])
  })

  test('sending to two models over the database channel stores two rows with distinct ids', async () => {
    const db = new FakeDatabaseManager()
    const container = new Container()
    container.instance(DatabaseManagerToken, db)
    Container.setInstance(container)
    class User {
      constructor(private readonly key: number) {}
      getKey() {
        return this.key
      }
      routeNotificationFor(): unknown {
        return this
      }
    }
    const dispatcher = new Dispatcher(container)
    dispatcher.extend('database', () => new DatabaseNotificationChannel())
    await dispatcher.sendNow([new User(1), new User(2)], { via: () => ['database'], toDatabase: () => ({ text: 'Hi' }) })

    const rows = (await db.table('notifications').get()).all()
    expect(rows.map((row) => row.notifiable_id)).toEqual([1, 2])
    expect(new Set(rows.map((row) => row.id)).size).toBe(2)
  })

  test('an unregistered channel throws UnknownNotificationChannelError, a Server error', async () => {
    const dispatcher = new Dispatcher(new Container())
    const notification: Notification = { via: () => ['sms'] }
    await expect(dispatcher.sendNow(ann, notification)).rejects.toThrow(UnknownNotificationChannelError)
    await expect(dispatcher.sendNow(ann, notification)).rejects.toMatchObject({ kind: 'Server', status: 500 })
  })

  test('an explicit channels list overrides via()', async () => {
    const sent: string[] = []
    const dispatcher = new Dispatcher(new Container())
    dispatcher.extend('mail', () => ({ send: async () => void sent.push('mail') }))
    dispatcher.extend('database', () => ({ send: async () => void sent.push('database') }))
    await dispatcher.sendNow(ann, { via: () => ['mail'] }, ['database'])
    expect(sent).toEqual(['database'])
  })

  test('no notifiables is a no-op', async () => {
    const dispatcher = new Dispatcher(new Container())
    await expect(dispatcher.sendNow([], { via: () => ['mail'] })).resolves.toBeUndefined()
  })

  test('send()/sendNow() accept any iterable of notifiables, such as a Database Collection', async () => {
    const sent: Notifiable[] = []
    const dispatcher = new Dispatcher(new Container())
    dispatcher.extend('mail', () => ({ send: async (n) => void sent.push(n) }))
    await dispatcher.send(new Collection([ann, bob]), { via: () => ['mail'] })
    await dispatcher.sendNow(new Set([ann]), { via: () => ['mail'] })
    expect(sent).toEqual([ann, bob, ann])
  })
})

describe('send() queueability (matches the Queue/Bus protocol exactly)', () => {
  test('a plain notification with no ShouldQueue fields sends immediately', async () => {
    const sent: Notifiable[] = []
    const dispatcher = new Dispatcher(new Container())
    dispatcher.extend('mail', () => ({ send: async (n) => void sent.push(n) }))
    await dispatcher.send(ann, { via: () => ['mail'] })
    expect(sent).toEqual([ann])
  })

  test('a notification with a ShouldQueue field is dispatched through BusDispatcher instead', async () => {
    const { container, dispatch } = fakeBus()
    const dispatcher = new Dispatcher(container)
    const notification = { via: () => ['mail'], queue: 'default' }
    await dispatcher.send(ann, notification)
    expect(dispatch).toHaveBeenCalledOnce()
  })

  test('a notification with a retryUntil() method is also treated as queueable', async () => {
    const { container, dispatch } = fakeBus()
    const dispatcher = new Dispatcher(container)
    const notification = { via: () => ['mail'], retryUntil: () => Date.now() + 1000 }
    await dispatcher.send(ann, notification)
    expect(dispatch).toHaveBeenCalledOnce()
  })

  test('a notification carrying Symbol.for("oriel:bus.shouldQueue") is treated as queueable, with no ShouldQueue fields at all', async () => {
    const { container, dispatch, dispatched } = fakeBus()
    const dispatcher = new Dispatcher(container)
    const notification: Notification & Record<PropertyKey, unknown> = { via: () => ['mail'] }
    notification[SHOULD_QUEUE] = true
    await dispatcher.send(ann, notification)
    expect(dispatch).toHaveBeenCalledOnce()
    expect(dispatched).toHaveLength(1) // genuinely deferred, not run inline
  })

  test('queues one job per notifiable per channel, each notifiable with its own copy and id', async () => {
    const { container, dispatched } = fakeBus()
    const dispatcher = new Dispatcher(container)
    class InvoicePaid {
      id?: string
      queue = 'notifications'
      via(notifiable: Notifiable) {
        return notifiable === ann ? ['mail', 'database'] : ['mail', 'database', 'slack']
      }
    }
    const notification = new InvoicePaid()
    await dispatcher.send([ann, bob], notification)

    const jobs = dispatched as SendQueuedNotifications[]
    expect(jobs.map((job) => [job.notifiables, job.channels])).toEqual([
      [[ann], ['mail']],
      [[ann], ['database']],
      [[bob], ['mail']],
      [[bob], ['database']],
      [[bob], ['slack']],
    ])
    expect(notification.id).toBeUndefined()
    for (const job of jobs) {
      expect(job.notification).not.toBe(notification)
      expect(job.notification).toBeInstanceOf(InvoicePaid)
      expect(job.notification.id).toMatch(/^[0-9a-f-]{36}$/)
      expect(job.queue).toBe('notifications')
      assertSerializable(job.notification, 'job.notification')
    }
    const annIds = new Set(jobs.slice(0, 2).map((job) => job.notification.id))
    const bobIds = new Set(jobs.slice(2).map((job) => job.notification.id))
    expect(annIds.size).toBe(1)
    expect(bobIds.size).toBe(1)
    expect([...annIds][0]).not.toBe([...bobIds][0])
  })

  test('a queued notification with a caller-preset id keeps it on every job', async () => {
    const { container, dispatched } = fakeBus()
    const dispatcher = new Dispatcher(container)
    const notification = { id: 'preset-id', via: () => ['mail'], queue: 'default' }
    await dispatcher.send([ann, bob], notification)
    expect((dispatched as SendQueuedNotifications[]).map((job) => job.notification.id)).toEqual(['preset-id', 'preset-id'])
  })

  test('queueing with no BusDispatcher bound throws NotificationQueueUnavailableError', async () => {
    const dispatcher = new Dispatcher(new Container())
    const notification = { via: () => ['mail'], queue: 'default' }
    await expect(dispatcher.send(ann, notification)).rejects.toThrow(NotificationQueueUnavailableError)
  })
})

/** Throws on a function in any own field, the way Queue's serializer rejects them. */
function assertSerializable(value: unknown, path = 'job', seen = new Set<unknown>()): void {
  if (typeof value === 'function') throw new Error(`${path} is a function and can't be queued`)
  if (typeof value !== 'object' || value === null || seen.has(value)) return
  seen.add(value)
  for (const [key, field] of Object.entries(value)) assertSerializable(field, `${path}.${key}`, seen)
}

describe('route()', () => {
  function bootDispatcher(): Dispatcher {
    const container = new Container()
    const dispatcher = new Dispatcher(container)
    container.instance(NotificationDispatcherToken, dispatcher)
    Container.setInstance(container)
    return dispatcher
  }

  test('returns an AnonymousNotifiable that notify()s through the bound dispatcher', async () => {
    const sent: Array<[Notifiable, Notification]> = []
    const dispatcher = bootDispatcher()
    dispatcher.extend('mail', () => ({ send: async (n, notif) => void sent.push([n, notif]) }))
    const notification: Notification = { via: () => ['mail'] }
    const onDemand = dispatcher.route('mail', 'ad-hoc@example.com')
    expect(onDemand).toBeInstanceOf(AnonymousNotifiable)
    expect(onDemand.routeNotificationFor('mail')).toBe('ad-hoc@example.com')
    await onDemand.notify(notification)
    expect(sent).toHaveLength(1)
    expect(sent[0]![0]).toBe(onDemand)
    expect(sent[0]![1].via).toBe(notification.via)
  })

  test('an on-demand notification skips the database channel instead of throwing', async () => {
    const sent: string[] = []
    const dispatcher = bootDispatcher()
    dispatcher.extend('mail', () => ({ send: async () => void sent.push('mail') }))
    dispatcher.extend('database', () => new DatabaseNotificationChannel())
    const notification: Notification = { via: () => ['mail', 'database'], toDatabase: () => ({}) }
    await expect(NotificationBase.route('mail', 'ad-hoc@example.com').notify(notification)).resolves.toBeUndefined()
    expect(sent).toEqual(['mail'])
  })

  test('route() chains, one route per channel', () => {
    const onDemand = bootDispatcher().route('mail', 'ann@example.com').route('slack', '#ops')
    expect(onDemand.routes).toEqual({ mail: 'ann@example.com', slack: '#ops' })
    expect(onDemand.routeNotificationFor('slack')).toBe('#ops')
    expect(onDemand.routeNotificationFor('sms')).toBeUndefined()
  })

  test('a queued notification sent on demand can be serialized and restored', async () => {
    const dispatched: Job[] = []
    const container = new Container()
    container.instance(BusDispatcherToken, {
      dispatch: async (job: Job) => {
        assertSerializable(job)
        dispatched.push(job)
      },
    } as unknown as BusDispatcher)
    const dispatcher = new Dispatcher(container)
    container.instance(NotificationDispatcherToken, dispatcher)
    Container.setInstance(container)

    class InvoicePaid {
      queue = 'notifications'
      via() {
        return ['mail']
      }
    }
    await dispatcher.route('mail', 'ann@example.com').notify(new InvoicePaid())

    const job = dispatched[0] as SendQueuedNotifications
    expect(job).toBeInstanceOf(SendQueuedNotifications)
    const [notifiable] = job.notifiables
    expect(notifiable).toBeInstanceOf(AnonymousNotifiable)
    // What the worker gets back: own fields restored onto the registered class's prototype.
    const restored = Object.assign(Object.create(AnonymousNotifiable.prototype) as AnonymousNotifiable, JSON.parse(JSON.stringify(notifiable)))
    expect(restored.routeNotificationFor('mail')).toBe('ann@example.com')
  })
})
