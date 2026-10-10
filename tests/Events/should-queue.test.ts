import { BusDispatcher, ClassRegistry as ClassRegistryToken, type ShouldQueue } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { CallQueuedListener, Dispatcher, isQueueableListener } from '@orieljs/events'
import { ClassRegistry } from '@orieljs/support'
import { beforeEach, expect, test } from 'vitest'
import { FakeBus } from './support/FakeBus'

class PostPublished {
  constructor(public readonly title: string) {}
}

let container: Container
let dispatcher: Dispatcher
let bus: FakeBus
const ran: string[] = []

/** Laravel's `class NotifyAuthor implements ShouldQueue`. */
class NotifyAuthor implements ShouldQueue {
  readonly shouldQueue = true
  handle(event: PostPublished) {
    ran.push(`notify ${event.title}`)
  }
}

class LogPublication {
  handle(event: PostPublished) {
    ran.push(`log ${event.title}`)
  }
}

beforeEach(() => {
  ran.length = 0
  container = new Container()
  container.singleton(ClassRegistryToken, ClassRegistry)
  bus = new FakeBus()
  container.instance(BusDispatcher, bus)
  dispatcher = new Dispatcher(container)
})

test('a listener that implements ShouldQueue is queued through CallQueuedListener, not run inline', async () => {
  dispatcher.listen(PostPublished, NotifyAuthor)
  dispatcher.listen(PostPublished, LogPublication)
  await dispatcher.dispatch(new PostPublished('Hello'))

  expect(ran).toEqual(['log Hello'])
  expect(bus.dispatched).toHaveLength(1)
  expect(bus.dispatched[0]).toBeInstanceOf(CallQueuedListener)
  expect(Object.hasOwn(bus.dispatched[0] as object, 'shouldQueue')).toBe(false) // the wrapper carries its own marker

  await container.run(() => bus.dispatched[0]!.handle())
  expect(ran).toEqual(['log Hello', 'notify Hello'])
})

test('the marker counts on the instance, its prototype, or as a static', () => {
  class OnPrototype {
    handle() {}
  }
  Object.defineProperty(OnPrototype.prototype, 'shouldQueue', { value: true })
  class AsStatic {
    static readonly shouldQueue = true
    handle() {}
  }
  expect(isQueueableListener(NotifyAuthor, new NotifyAuthor())).toBe(true)
  expect(isQueueableListener(OnPrototype, new OnPrototype())).toBe(true)
  expect(isQueueableListener(AsStatic, new AsStatic())).toBe(true)
  expect(isQueueableListener(LogPublication, Object.assign(new LogPublication(), { shouldQueue: false }))).toBe(false)
  expect(isQueueableListener(LogPublication, new LogPublication())).toBe(false)
})
