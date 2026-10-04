import type {
  BusDispatcher, CacheRepository, EventDispatcher, Filesystem, InertiaFactory, Job, LiveEffects, LiveManager, Mailer, Queue,
  ViewFactory,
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

test('live effects carry listeners, object event params and navigate redirects', () => {
  expectTypeOf<NonNullable<LiveEffects['dispatches']>[number]>().toEqualTypeOf<{ name: string; params: Record<string, unknown>; self?: true; to?: string }>()
  expectTypeOf<LiveEffects['listeners']>().toEqualTypeOf<string[] | undefined>()
  expectTypeOf<LiveEffects['redirectUsingNavigate']>().toEqualTypeOf<true | undefined>()
  expectTypeOf<LiveManager['mount']>().toBeCallableWith('counter', { count: 1 }, 'c1')
  expectTypeOf<LiveManager['mount']>().returns.resolves.toEqualTypeOf<string>()
  // A full-page component as a route action: Route.get('/counter', Counter) calls __invoke(), which asks for its page.
  expectTypeOf<LiveManager['page']>().parameter(0).toEqualTypeOf<object>()
  expectTypeOf<LiveManager['page']>().returns.resolves.toEqualTypeOf<unknown>()
})

test('the view factory renders TSX to a string', () => {
  expectTypeOf<ViewFactory['renderToString']>().parameters.toEqualTypeOf<[node: unknown]>()
  expectTypeOf<ViewFactory['renderToString']>().returns.resolves.toEqualTypeOf<string>()
})
