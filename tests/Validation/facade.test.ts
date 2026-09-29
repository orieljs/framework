import { ValidationFactory as ValidationFactoryToken } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { ValidationFactoryImpl, Validator } from '@orieljs/validation'
import { afterEach, expect, test } from 'vitest'

function boot() {
  const container = new Container()
  container.instance(ValidationFactoryToken, new ValidationFactoryImpl())
  Container.setInstance(container)
}

afterEach(() => Container.setInstance(undefined))

test('the Validator facade proxies make() to the resolved ValidationFactory', async () => {
  boot()
  const validator = Validator.make({ name: 'Ann' }, { name: 'required' })
  expect(await validator.passes()).toBe(true)
})

test('the Validator facade proxies extend()', async () => {
  boot()
  Validator.extend('uppercase', (_attribute, value) => typeof value === 'string' && value === value.toUpperCase())
  const failing = Validator.make({ code: 'abc' }, { code: 'uppercase' })
  expect(await failing.fails()).toBe(true)
  const passing = Validator.make({ code: 'ABC' }, { code: 'uppercase' })
  expect(await passing.passes()).toBe(true)
})

test('with no container available, calling the facade throws ContainerNotAvailableError', async () => {
  Container.setInstance(undefined)
  expect(() => Validator.make({}, {})).toThrow()
})
