import { token } from '@orieljs/contracts'
import { Container, ContainerNotAvailableError } from '@orieljs/container'
import { facade, type Facade } from '@orieljs/support'
import { afterEach, expect, test } from 'vitest'

interface Greeter { prefix: string; greet(name: string): string }
const Greeter = token<Greeter>('Test.Greeter')
class RealGreeter implements Greeter {
  prefix = 'Hello'
  greet(name: string) { return `${this.prefix}, ${name}` } // uses `this`: the facade must bind it
}

const Greet = facade(Greeter, {
  fake(this: Facade<Greeter>) {
    const fake: Greeter = { prefix: 'Fake', greet: (n) => `fake ${n}` }
    this.swap(fake)
    return fake
  },
})

afterEach(() => Container.setInstance(undefined))

test('proxies method calls to the resolved instance with the right this', () => {
  const c = new Container()
  c.singleton(Greeter, RealGreeter)
  Container.setInstance(c)
  expect(Greet.greet('Ann')).toBe('Hello, Ann')
  expect(Greet.prefix).toBe('Hello')
  expect(Greet.getFacadeRoot()).toBeInstanceOf(RealGreeter)
})

test('resolves from the current scope on every access', async () => {
  const root = new Container()
  const scope = root.createScope()
  scope.instance(Greeter, { prefix: 'Scoped', greet: () => 'scoped' })
  expect(await scope.run(async () => Greet.greet('x'))).toBe('scoped')
})

test('extras can swap in a fake', () => {
  const c = new Container()
  c.singleton(Greeter, RealGreeter)
  Container.setInstance(c)
  Greet.fake()
  expect(Greet.greet('Ann')).toBe('fake Ann')
})

test('is not thenable, so awaiting a facade does not resolve it', async () => {
  expect((Greet as unknown as { then?: unknown }).then).toBeUndefined()
})

test('throws ContainerNotAvailableError when no app is running (Review Focus #5)', () => {
  expect(() => Greet.greet('x')).toThrow(ContainerNotAvailableError)
  expect(() => Greet.greet('x')).toThrow(/Test\.Greeter/)
})
