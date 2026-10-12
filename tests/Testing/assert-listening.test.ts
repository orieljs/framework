import { Container } from '@orieljs/container'
import { Dispatcher } from '@orieljs/events'
import { EventFake } from '@orieljs/testing'
import { describe, expect, test } from 'vitest'

class PostPublished {}
class PostDeleted {}

class SendPostLiveNotification {
  async handle(_event: PostPublished): Promise<void> {}
}

class UpdateSearchIndex {
  async handle(_event: PostPublished): Promise<void> {}
}

class PostSubscriber {
  onPublished(_event: PostPublished): void {}
  onDeleted(_event: PostDeleted): void {}
}

function fake(): EventFake {
  const dispatcher = new Dispatcher(new Container())
  dispatcher.listen(PostPublished, SendPostLiveNotification)
  dispatcher.listen(PostDeleted, [PostSubscriber, 'onDeleted'])
  dispatcher.listen('posts.*', () => undefined)
  return new EventFake(dispatcher)
}

describe("assertListening(event, listener), Laravel's two-argument form", () => {
  test('passes when the listener class is attached to the event', () => {
    fake().assertListening(PostPublished, SendPostLiveNotification)
  })

  test('fails, naming both, when another listener is attached or none', () => {
    expect(() => fake().assertListening(PostPublished, UpdateSearchIndex)).toThrow(
      'Event [PostPublished] does not have the [UpdateSearchIndex] listener attached to it',
    )
    expect(() => fake().assertListening(PostDeleted, SendPostLiveNotification)).toThrow(
      'Event [PostDeleted] does not have the [SendPostLiveNotification] listener attached to it',
    )
  })

  test('a [Class, method] listener matches the same pair; a class matches its handle method', () => {
    const events = fake()
    events.assertListening(PostDeleted, [PostSubscriber, 'onDeleted'])
    expect(() => events.assertListening(PostDeleted, [PostSubscriber, 'onPublished'])).toThrow(
      'Event [PostDeleted] does not have the [PostSubscriber@onPublished] listener attached to it',
    )
    events.assertListening(PostPublished, [SendPostLiveNotification, 'handle'])
  })

  test('a closure matches itself; Function stands for any closure (Laravel\'s Closure::class)', () => {
    const dispatcher = new Dispatcher(new Container())
    const audit = (): void => undefined
    dispatcher.listen('orders.placed', audit)
    const events = new EventFake(dispatcher)
    events.assertListening('orders.placed', audit)
    events.assertListening('orders.placed', Function)
    expect(() => events.assertListening('orders.placed', () => undefined)).toThrow('Event [orders.placed] does not have the [Closure] listener attached to it')
    expect(() => events.assertListening(PostPublished, Function)).toThrow()
  })

  test('wildcard listeners count for a string event they match', () => {
    fake().assertListening('posts.created', Function)
  })

  test('with only the event it still asserts any listener at all', () => {
    fake().assertListening(PostPublished)
    expect(() => fake().assertListening(class Unheard {})).toThrow('Event [Unheard] does not have any listeners.')
  })
})
