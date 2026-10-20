import { BusDispatcher, ClassRegistry as ClassRegistryToken } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { CallQueuedListener, Dispatcher, EventsNeedBusDispatcherError, EventsNeedClassRegistryError } from '@orieljs/events'
import { ClassRegistry } from '@orieljs/support'
import { beforeEach, describe, expect, test } from 'vitest'
import { FakeBus } from './support/FakeBus'

class UserRegistered {
  constructor(public readonly name: string) {}
}

let container: Container
let dispatcher: Dispatcher
let bus: FakeBus

beforeEach(() => {
  container = new Container()
  container.singleton(ClassRegistryToken, ClassRegistry)
  bus = new FakeBus()
  container.instance(BusDispatcher, bus)
  dispatcher = new Dispatcher(container)
})

describe('queued listeners (Review Focus #3)', () => {
  test('a listener carrying the Bus shouldQueue prototype marker is never run inline', async () => {
    let ran = false
    const SHOULD_QUEUE = Symbol.for('oriel:bus.shouldQueue')
    class SendWelcomeEmail {
      handle(_event: UserRegistered) {
        ran = true
      }
    }
    // Simulates extending Bus's real Queueable class, without Events importing @orieljs/bus.
    ;(SendWelcomeEmail.prototype as unknown as Record<symbol, boolean>)[SHOULD_QUEUE] = true

    dispatcher.listen(UserRegistered, SendWelcomeEmail)
    const responses = await dispatcher.dispatch(new UserRegistered('Ann'))

    expect(ran).toBe(false)
    expect(responses).toEqual([undefined])
    expect(bus.dispatched).toHaveLength(1)
    expect(bus.dispatched[0]).toBeInstanceOf(CallQueuedListener)

    await container.run(() => bus.dispatched[0]!.handle())
    expect(ran).toBe(true)
  })

  test('a static queue option (e.g. static queue) also marks a listener as queued, and travels onto the job', async () => {
    class LogRegistration {
      static queue = 'notifications'
      handle() {}
    }
    dispatcher.listen(UserRegistered, LogRegistration)
    await dispatcher.dispatch(new UserRegistered('Ann'))
    const job = bus.dispatched[0] as CallQueuedListener
    expect(job.queue).toBe('notifications')
  })

  test('a static uniqueId() method also marks a listener as queued', async () => {
    let ran = false
    class UniqueListener {
      static uniqueId() {
        return 'once'
      }
      handle() {
        ran = true
      }
    }
    dispatcher.listen(UserRegistered, UniqueListener)
    await dispatcher.dispatch(new UserRegistered('Ann'))
    expect(ran).toBe(false)
    expect(bus.dispatched).toHaveLength(1)
  })

  test('an instance queue option (a plain class field, not static) also marks a listener as queued', async () => {
    // The Queue/Bus protocol's isQueueable() reads these off the constructed instance, not the class, and Mail
    // and Notifications already do the same — this listener has no static fields and no prototype marker at all.
    class LogRegistration {
      queue = 'emails'
      handle() {}
    }
    dispatcher.listen(UserRegistered, LogRegistration)
    await dispatcher.dispatch(new UserRegistered('Ann'))
    expect(bus.dispatched).toHaveLength(1)
    const job = bus.dispatched[0] as CallQueuedListener
    expect(job.queue).toBe('emails')
  })

  test('a method-valued queue option (e.g. backoff()) is resolved by calling it, not copied as a function', async () => {
    class LogRegistration {
      static queue = 'default'
      backoff() {
        return [1, 5]
      }
      handle() {}
    }
    dispatcher.listen(UserRegistered, LogRegistration)
    await dispatcher.dispatch(new UserRegistered('Ann'))
    const job = bus.dispatched[0] as CallQueuedListener
    expect(job.backoff).toEqual([1, 5])
    for (const value of Object.values(job)) expect(typeof value).not.toBe('function')
  })

  test('a plain listener class (no queueing markers) still runs inline, synchronously with dispatch()', async () => {
    let ran = false
    class SendWelcomeEmail {
      handle() {
        ran = true
      }
    }
    dispatcher.listen(UserRegistered, SendWelcomeEmail)
    await dispatcher.dispatch(new UserRegistered('Ann'))
    expect(ran).toBe(true)
    expect(bus.dispatched).toHaveLength(0)
  })

  test('a queued [Class, method] tuple listener is wrapped with the named method, not "handle"', async () => {
    class Subscriber {
      static queue = 'default'
      onUserRegistered() {}
    }
    dispatcher.listen(UserRegistered, [Subscriber, 'onUserRegistered'])
    await dispatcher.dispatch(new UserRegistered('Ann'))
    const job = bus.dispatched[0] as CallQueuedListener
    expect(job.method).toBe('onUserRegistered')
  })

  test('until() never halts on a queued listener: it always contributes undefined', async () => {
    class QueuedListener {
      static queue = 'default'
      handle() {
        return false // never runs synchronously, so it can't cancel anything the way an inline listener could
      }
    }
    dispatcher.listen('post.creating', QueuedListener)
    const result = await dispatcher.until('post.creating', [{}])
    expect(result).toBeUndefined()
  })

  test('dispatching a queued listener without a bound BusDispatcher throws EventsNeedBusDispatcherError', async () => {
    const bareContainer = new Container()
    bareContainer.singleton(ClassRegistryToken, ClassRegistry)
    const bareDispatcher = new Dispatcher(bareContainer)
    class QueuedListener {
      static queue = 'default'
      handle() {}
    }
    bareDispatcher.listen(UserRegistered, QueuedListener)
    const result = bareDispatcher.dispatch(new UserRegistered('Ann'))
    await expect(result).rejects.toThrow(EventsNeedBusDispatcherError)
    await expect(result).rejects.toThrow(/QueuedListener/)
  })

  test('dispatching a queued listener without a bound ClassRegistry throws EventsNeedClassRegistryError', async () => {
    const bareContainer = new Container()
    bareContainer.instance(BusDispatcher, new FakeBus())
    const bareDispatcher = new Dispatcher(bareContainer)
    class QueuedListener {
      static queue = 'default'
      handle() {}
    }
    bareDispatcher.listen(UserRegistered, QueuedListener)
    await expect(bareDispatcher.dispatch(new UserRegistered('Ann'))).rejects.toThrow(EventsNeedClassRegistryError)
  })

  test("failed() forwards to the listener's own failed(), with the event args plus the error", async () => {
    const seen: unknown[] = []
    class QueuedListener {
      static queue = 'default'
      handle() {}
      failed(event: unknown, error: unknown) {
        seen.push([event, error])
      }
    }
    dispatcher.listen(UserRegistered, QueuedListener)
    const event = new UserRegistered('Ann')
    await dispatcher.dispatch(event)
    const job = bus.dispatched[0] as CallQueuedListener
    const error = new Error('boom')
    await container.run(() => job.failed(error))
    expect(seen).toEqual([[event, error]])
  })

  test("displayName() reports the listener's own class name, not the wrapper's", async () => {
    class QueuedListener {
      static queue = 'default'
      handle() {}
    }
    dispatcher.listen(UserRegistered, QueuedListener)
    await dispatcher.dispatch(new UserRegistered('Ann'))
    const job = bus.dispatched[0] as CallQueuedListener
    expect(job.displayName()).toBe('QueuedListener')
  })

  test("retryUntil() and middleware() delegate to the listener's own methods when it defines them, or fall back", async () => {
    class QueuedListener {
      static queue = 'default'
      handle() {}
      retryUntil() {
        return new Date('2030-01-01T00:00:00Z')
      }
      middleware() {
        return ['throttle']
      }
    }
    dispatcher.listen(UserRegistered, QueuedListener)
    await dispatcher.dispatch(new UserRegistered('Ann'))
    const job = bus.dispatched[0] as CallQueuedListener
    await container.run(() => {
      expect(job.retryUntil()).toEqual(new Date('2030-01-01T00:00:00Z'))
      expect(job.middleware()).toEqual(['throttle'])
    })

    class PlainQueuedListener {
      static queue = 'default'
      handle() {}
    }
    const plainDispatcher = new Dispatcher(container)
    plainDispatcher.listen(UserRegistered, PlainQueuedListener)
    await plainDispatcher.dispatch(new UserRegistered('Bob'))
    const plainJob = bus.dispatched[1] as CallQueuedListener
    await container.run(() => {
      expect(plainJob.retryUntil()).toBeUndefined()
      expect(plainJob.middleware()).toEqual([])
    })
  })
})

describe('a unique queued listener (Laravel 13\'s ShouldBeUnique listeners)', () => {
  const UNIQUE = Symbol.for('oriel:bus.unique')
  class OrderShipped {
    constructor(public readonly orderId: number) {}
  }

  test('uniqueId(event) and the other members, read off the listener at dispatch, travel as the job\'s spec', async () => {
    class SendShipmentNotification {
      readonly shouldQueue = true
      uniqueFor = 3600
      uniqueId(event: OrderShipped) {
        return event.orderId
      }
      uniqueVia() {
        return 'redis'
      }
      handle(_event: OrderShipped) {}
    }
    dispatcher.listen(OrderShipped, SendShipmentNotification)
    await dispatcher.dispatch(new OrderShipped(7))
    const job = bus.dispatched[0] as unknown as Record<symbol, unknown>
    expect(job[UNIQUE]).toEqual({ name: 'SendShipmentNotification', id: '7', for: 3600, via: 'redis' })
    expect(Object.keys(job)).not.toContain('uniqueId')
  })

  test('a static uniqueId() counts too; a listener with no unique member carries no spec', async () => {
    class Once {
      static uniqueId() {
        return 'once'
      }
      handle() {}
    }
    class Plain {
      readonly shouldQueue = true
      handle() {}
    }
    dispatcher.listen(OrderShipped, Once)
    dispatcher.listen(OrderShipped, Plain)
    await dispatcher.dispatch(new OrderShipped(1))
    expect((bus.dispatched[0] as unknown as Record<symbol, unknown>)[UNIQUE]).toEqual({ name: 'Once', id: 'once' })
    expect((bus.dispatched[1] as unknown as Record<symbol, unknown>)[UNIQUE]).toBeUndefined()
  })
})
