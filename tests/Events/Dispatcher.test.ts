import type { Container } from '@orieljs/contracts'
import { Container as ContainerImpl } from '@orieljs/container'
import { Dispatcher, InvalidListenerError } from '@orieljs/events'
import { beforeEach, describe, expect, test } from 'vitest'

class UserRegistered {
  constructor(public readonly name: string) {}
}

let container: Container
let dispatcher: Dispatcher

beforeEach(() => {
  container = new ContainerImpl()
  dispatcher = new Dispatcher(container)
})

describe('class events', () => {
  test('dispatch(event) calls listeners with the event instance itself', async () => {
    const seen: unknown[] = []
    dispatcher.listen(UserRegistered, (event) => seen.push(event))
    const event = new UserRegistered('Ann')
    await dispatcher.dispatch(event)
    expect(seen).toEqual([event])
  })

  test('only listeners registered for the exact class run', async () => {
    class OtherEvent {}
    const seen: string[] = []
    dispatcher.listen(UserRegistered, () => seen.push('user'))
    dispatcher.listen(OtherEvent, () => seen.push('other'))
    await dispatcher.dispatch(new UserRegistered('Ann'))
    expect(seen).toEqual(['user'])
  })

  test('listeners run in registration order and dispatch() returns every response', async () => {
    const order: string[] = []
    dispatcher.listen(UserRegistered, () => (order.push('a'), 'a-result'))
    dispatcher.listen(UserRegistered, () => (order.push('b'), 'b-result'))
    const responses = await dispatcher.dispatch(new UserRegistered('Ann'))
    expect(order).toEqual(['a', 'b'])
    expect(responses).toEqual(['a-result', 'b-result'])
  })
})

describe('listeners added during a dispatch', () => {
  test('a listener registered while dispatching does not run in that same dispatch, only the next one', async () => {
    const seen: string[] = []
    dispatcher.listen(UserRegistered, () => {
      seen.push('first')
      dispatcher.listen(UserRegistered, () => seen.push('second'))
    })
    await dispatcher.dispatch(new UserRegistered('Ann'))
    expect(seen).toEqual(['first'])

    await dispatcher.dispatch(new UserRegistered('Bob'))
    expect(seen).toEqual(['first', 'first', 'second'])
  })
})

describe('string events (Database and Auth rely on this exact calling convention)', () => {
  test('dispatch(name, payload) spreads the payload into the listener', async () => {
    const seen: unknown[] = []
    dispatcher.listen('eloquent.created: Post', (model) => seen.push(model))
    const model = { id: 1 }
    await dispatcher.dispatch('eloquent.created: Post', [model])
    expect(seen).toEqual([model])
  })

  test('multiple payload items are all spread as separate arguments', async () => {
    const seen: unknown[] = []
    dispatcher.listen('order.shipped', (order, tracking) => seen.push([order, tracking]))
    await dispatcher.dispatch('order.shipped', [{ id: 9 }, 'TRACK-1'])
    expect(seen).toEqual([[{ id: 9 }, 'TRACK-1']])
  })
})

describe('listener forms', () => {
  test('a class with a handle() method is resolved through the container', async () => {
    const seen: unknown[] = []
    class SendWelcomeEmail {
      handle(event: UserRegistered) {
        seen.push(event.name)
      }
    }
    dispatcher.listen(UserRegistered, SendWelcomeEmail)
    await dispatcher.dispatch(new UserRegistered('Ann'))
    expect(seen).toEqual(['Ann'])
  })

  test('a [Class, method] tuple calls the named method', async () => {
    const seen: string[] = []
    class Subscriber {
      onUserRegistered(event: UserRegistered) {
        seen.push(event.name)
      }
    }
    dispatcher.listen(UserRegistered, [Subscriber, 'onUserRegistered'])
    await dispatcher.dispatch(new UserRegistered('Ann'))
    expect(seen).toEqual(['Ann'])
  })

  test('listen() accepts an array of events for one listener', async () => {
    const seen: string[] = []
    class Created {}
    class Updated {}
    dispatcher.listen([Created, Updated], () => seen.push('ran'))
    await dispatcher.dispatch(new Created())
    await dispatcher.dispatch(new Updated())
    expect(seen).toEqual(['ran', 'ran'])
  })

  test('an invalid listener throws InvalidListenerError, naming the event', () => {
    expect(() => dispatcher.listen('bad.event', 42 as never)).toThrow(InvalidListenerError)
    expect(() => dispatcher.listen('bad.event', 42 as never)).toThrow(/bad\.event/)
  })
})

describe('hasListeners / forget', () => {
  test('hasListeners is false until a listener is registered, true after, false after forget()', async () => {
    expect(dispatcher.hasListeners(UserRegistered)).toBe(false)
    dispatcher.listen(UserRegistered, () => undefined)
    expect(dispatcher.hasListeners(UserRegistered)).toBe(true)
    dispatcher.forget(UserRegistered)
    expect(dispatcher.hasListeners(UserRegistered)).toBe(false)
    expect(await dispatcher.dispatch(new UserRegistered('Ann'))).toEqual([])
  })
})
