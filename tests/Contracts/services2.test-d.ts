import type {
  BusDispatcher, CacheRepository, EventDispatcher, Filesystem, InertiaFactory, Job, LiveManager, Mailer, Queue,
} from '@orieljs/contracts'
import { expectTypeOf, test } from 'vitest'

class SendInvoice implements Job {
  constructor(public orderId = 0) {}
  async handle() {}
}
class OrderShipped { constructor(public id = 1) {} }

test('queue + bus accept jobs', () => {
  expectTypeOf<Queue['push']>().toBeCallableWith(new SendInvoice(1))
  expectTypeOf<BusDispatcher['dispatch']>().toBeCallableWith(new SendInvoice(1))
})

test('cache.remember infers the callback type', () => {
  const cache = {} as CacheRepository
  expectTypeOf(cache.remember('k', 60, async () => 42)).resolves.toEqualTypeOf<number>()
})

test('events accept class events and closures', () => {
  const events = {} as EventDispatcher
  expectTypeOf(events.listen<OrderShipped>).toBeCallableWith(OrderShipped, (e: OrderShipped) => void e.id)
})

test('other surfaces exist', () => {
  expectTypeOf<Mailer['to']>().toBeFunction()
  expectTypeOf<Filesystem['put']>().returns.resolves.toEqualTypeOf<boolean>()
  expectTypeOf<InertiaFactory['render']>().toBeFunction()
  expectTypeOf<LiveManager['update']>().toBeFunction()
})
