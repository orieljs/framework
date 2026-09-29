import { EventDispatcher, type Application, type Class, type Listener } from '@orieljs/contracts'
import { EventFake } from '@orieljs/testing'
import { describe, expect, test } from 'vitest'
import { KernelTest } from './support/app'

class OrderShipped {
  constructor(readonly orderId: number) {}
}
class OrderCancelled {}

/** A stand-in for Events' dispatcher: runs closures, returns their results. */
class RealDispatcher implements EventDispatcher {
  readonly listeners = new Map<unknown, Array<(...args: unknown[]) => unknown>>()
  listen<E>(events: Class<E> | string | Array<Class<E> | string>, listener: Listener<E>): void {
    for (const event of [events].flat()) this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener as (...args: unknown[]) => unknown])
  }
  hasListeners(event: Class<unknown> | string): boolean {
    return (this.listeners.get(event) ?? []).length > 0
  }
  async dispatch(event: object | string, payload: unknown[] = []): Promise<unknown[]> {
    const key = typeof event === 'string' ? event : event.constructor
    return (this.listeners.get(key) ?? []).map((listener) => (typeof event === 'string' ? listener(...payload) : listener(event)))
  }
  async until(event: object | string, payload: unknown[] = []): Promise<unknown> {
    return (await this.dispatch(event, payload)).find((result) => result !== undefined)
  }
  subscribe(): void {}
  forget(event: Class<unknown> | string): void {
    this.listeners.delete(event)
  }
}

class EventTest extends KernelTest {
  real = new RealDispatcher()
  protected override defineEnvironment(app: Application): void {
    super.defineEnvironment(app)
    this.real = new RealDispatcher()
    app.instance(EventDispatcher, this.real)
  }
}

const t = EventTest.boot()

describe('EventFake', () => {
  test('fake() swaps the bound dispatcher; code resolving the token at call time records instead of running listeners', async () => {
    const ran: string[] = []
    t.app.make(EventDispatcher).listen(OrderShipped, () => void ran.push('listener'))
    const events = EventFake.fake()
    expect(t.app.make(EventDispatcher)).toBe(events)
    await t.app.make(EventDispatcher).dispatch(new OrderShipped(7))
    expect(ran).toEqual([])
    events.assertDispatched(OrderShipped)
    events.assertDispatched(OrderShipped, (event) => event.orderId === 7)
    events.assertDispatched(OrderShipped, 1)
    events.assertDispatchedTimes(OrderShipped, 1)
    events.assertNotDispatched(OrderCancelled)
    events.assertNotDispatched(OrderShipped, (event) => event.orderId === 8)
    expect(events.dispatched(OrderShipped)).toEqual([new OrderShipped(7)])
    expect(events.hasDispatched(OrderShipped)).toBe(true)
    expect(() => events.assertDispatched(OrderCancelled)).toThrow('The expected [OrderCancelled] event was not dispatched.')
    expect(() => events.assertDispatchedTimes(OrderShipped, 2)).toThrow('dispatched 1 times instead of 2 times')
    expect(() => events.assertNotDispatched(OrderShipped)).toThrow('The unexpected [OrderShipped] event was dispatched.')
    expect(() => events.assertNothingDispatched()).toThrow('1 unexpected events were dispatched:\n\n- OrderShipped')
  })

  test('string events record their payload; class names work as targets', async () => {
    const events = EventFake.fake()
    await t.app.make(EventDispatcher).dispatch('user.login', [{ id: 1 }, 'remember'])
    events.assertDispatched('user.login', (_name, payload) => payload[1] === 'remember')
    await t.app.make(EventDispatcher).dispatch(new OrderShipped(1))
    events.assertDispatched('OrderShipped')
  })

  test('the next test has the real dispatcher again', () => {
    expect(t.app.make(EventDispatcher)).toBeInstanceOf(RealDispatcher)
  })

  test('only the listed events are faked; the rest reach the original dispatcher (model events keep working)', async () => {
    const ran: string[] = []
    t.real.listen('eloquent.saving: Post', () => void ran.push('saving'))
    const events = EventFake.fake([OrderShipped])
    await t.app.make(EventDispatcher).dispatch(new OrderShipped(1))
    expect(await t.app.make(EventDispatcher).until('eloquent.saving: Post', [{}])).toBeUndefined()
    expect(ran).toEqual(['saving'])
    events.assertDispatched(OrderShipped)
    events.assertNotDispatched('eloquent.saving: Post')
  })

  test('until() on a faked event returns undefined, never false, so halting model events proceed', async () => {
    const events = EventFake.fake()
    expect(await events.until('eloquent.saving: Post', [{}])).toBeUndefined()
    events.assertDispatched('eloquent.saving: Post')
  })

  test('fakeExcept() and except() let chosen events through', async () => {
    const ran: string[] = []
    t.real.listen(OrderCancelled, () => void ran.push('cancelled'))
    const events = EventFake.fakeExcept(OrderCancelled)
    await events.dispatch(new OrderCancelled())
    await events.dispatch(new OrderShipped(1))
    expect(ran).toEqual(['cancelled'])
    events.assertNotDispatched(OrderCancelled)
    events.except('user.login')
    await events.dispatch('user.login')
    events.assertNotDispatched('user.login')
  })

  test('faking twice keeps the real dispatcher underneath; listen/hasListeners/forget reach it', () => {
    EventFake.fake()
    const second = EventFake.fake()
    expect(second.dispatcher).toBe(t.real)
    second.listen('x', () => 1)
    second.assertListening('x')
    second.forget('x')
    expect(() => second.assertListening('x')).toThrow('Event [x] does not have any listeners.')
    second.assertNothingDispatched()
  })
})
