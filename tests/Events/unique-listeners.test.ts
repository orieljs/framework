import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Application, CallQueuedListener, Event, Queue } from '@orieljs/framework'
import { ConfigRepository, type Application as AppContract, type ShouldQueue } from '@orieljs/framework/contracts'
import { TestCase } from '@orieljs/framework/testing'
import { afterEach, beforeEach, expect, test } from 'vitest'

class OrderShipped {
  constructor(readonly orderId: number) {}
}

const handled: number[] = []

/** Laravel 13: `class SendShipmentNotification implements ShouldQueue, ShouldBeUnique` with uniqueId($event). */
class SendShipmentNotification implements ShouldQueue {
  readonly shouldQueue = true
  uniqueId(event: OrderShipped): number {
    return event.orderId
  }
  handle(event: OrderShipped): void {
    handled.push(event.orderId)
  }
}

/** The framework's application in a temporary folder, with the array cache and the sync queue. */
class UniqueListenerTest extends TestCase {
  static override hooks = { beforeEach, afterEach }
  #dir = ''

  override createApplication() {
    this.#dir = mkdtempSync(join(tmpdir(), 'oriel-unique-listener-'))
    return Application.configure({ basePath: this.#dir }).create()
  }

  protected override defineEnvironment(app: AppContract): void {
    app.make(ConfigRepository).set('queue.default', 'sync')
    app.make(ConfigRepository).set('cache.default', 'array')
  }

  override async setUp(): Promise<void> {
    await super.setUp()
    handled.length = 0
    Event.listen(OrderShipped, SendShipmentNotification)
  }

  override async tearDown(): Promise<void> {
    await super.tearDown()
    rmSync(this.#dir, { recursive: true, force: true })
  }
}

UniqueListenerTest.boot()

test('the same event twice queues the listener once while the first is pending; another order is queued', async () => {
  const queue = Queue.fake()
  await Event.dispatch(new OrderShipped(7))
  await Event.dispatch(new OrderShipped(7))
  await Event.dispatch(new OrderShipped(8))
  queue.assertPushed(CallQueuedListener, 2)
})

test('on the sync queue the lock goes once the listener ran, so the next event runs it again', async () => {
  await Event.dispatch(new OrderShipped(7))
  await Event.dispatch(new OrderShipped(7))
  expect(handled).toEqual([7, 7])
})
