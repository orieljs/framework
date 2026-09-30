import type { InertiaFactory, InertiaOnceProp, InertiaPage, InertiaScrollProp, InertiaSsrGateway, RouteName, Router } from '@orieljs/contracts'
import { InertiaSsrGateway as SsrGatewayToken } from '@orieljs/contracts'
import { expectTypeOf, test } from 'vitest'

test('the page object follows protocol v3', () => {
  expectTypeOf<InertiaPage['version']>().toEqualTypeOf<string>()
  expectTypeOf<InertiaPage['onceProps']>().toEqualTypeOf<Record<string, InertiaOnceProp> | undefined>()
  expectTypeOf<InertiaPage['scrollProps']>().toEqualTypeOf<Record<string, InertiaScrollProp> | undefined>()
  expectTypeOf<InertiaPage['clearHistory']>().toEqualTypeOf<true | undefined>()
  expectTypeOf<InertiaPage['flash']>().toEqualTypeOf<Record<string, unknown> | undefined>()
})

test('the factory covers the v3 prop types and flash', () => {
  expectTypeOf<InertiaFactory['once']>().toBeFunction()
  expectTypeOf<InertiaFactory['scroll']>().toBeFunction()
  expectTypeOf<InertiaFactory['deepMerge']>().toBeFunction()
  expectTypeOf<ReturnType<InertiaFactory['getVersion']>>().toEqualTypeOf<Promise<string>>()
  expectTypeOf<InertiaSsrGateway['dispatch']>().returns.toEqualTypeOf<Promise<{ head: string; body: string } | undefined>>()
  expectTypeOf(SsrGatewayToken.id).toBeSymbol()
})

test('Router.inertia() and route names', () => {
  expectTypeOf<Router['inertia']>().parameters.toEqualTypeOf<[uri: string, component: string, props?: Record<string, unknown>]>()
  // Nothing is generated in the framework's own program: any string is a route name.
  expectTypeOf<RouteName>().toEqualTypeOf<string>()
})
