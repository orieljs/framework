import type { MiddlewareReference, Route, RouteRegistrar, Router, RoutingPaths } from '@orieljs/contracts'
import { expectTypeOf, test } from 'vitest'

test('RoutingPaths takes one route file or several per group', () => {
  expectTypeOf<RoutingPaths['web']>().toEqualTypeOf<string | string[] | undefined>()
  expectTypeOf<RoutingPaths['api']>().toEqualTypeOf<string | string[] | undefined>()
  expectTypeOf<RoutingPaths['console']>().toEqualTypeOf<string | undefined>()
})

test("middleware() takes arrays as well as varargs (Route.middleware(['auth', 'verified']))", () => {
  type Argument = MiddlewareReference | readonly MiddlewareReference[]
  expectTypeOf<Route['middleware']>().parameters.toEqualTypeOf<Argument[]>()
  expectTypeOf<RouteRegistrar['middleware']>().parameters.toEqualTypeOf<Argument[]>()
  expectTypeOf<Router['middleware']>().parameters.toEqualTypeOf<Argument[]>()
  const router = {} as Router
  expectTypeOf(router.middleware).toBeCallableWith(['auth', 'verified'])
  expectTypeOf(router.middleware).toBeCallableWith('auth', ['verified', 'throttle:6,1'])
  expectTypeOf(router.get('/', () => 'x').middleware).toBeCallableWith(['signed', 'throttle:6,1'] as const)
})
