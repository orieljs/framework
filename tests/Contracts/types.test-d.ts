import type { Abstract, Application, ConfigRepository, Container, Token } from '@orieljs/contracts'
import { Application as ApplicationToken, ConfigRepository as ConfigToken } from '@orieljs/contracts'
import { expectTypeOf, test } from 'vitest'

test('tokens carry their interface type', () => {
  expectTypeOf(ConfigToken).toEqualTypeOf<Token<ConfigRepository>>()
  expectTypeOf(ApplicationToken).toEqualTypeOf<Token<Application>>()
})

test('classes and tokens are both valid abstracts', () => {
  class Foo {}
  expectTypeOf(Foo).toMatchTypeOf<Abstract<Foo>>()
  expectTypeOf(ConfigToken).toMatchTypeOf<Abstract<ConfigRepository>>()
})

test('Application exposes terminating() and setRunningInConsole()', () => {
  expectTypeOf<Application['terminating']>().toEqualTypeOf<(callback: () => void | Promise<void>) => void>()
  expectTypeOf<Application['setRunningInConsole']>().toEqualTypeOf<(value?: boolean) => void>()
})

test('Application is a Container', () => {
  expectTypeOf<Application>().toMatchTypeOf<Container>()
})
