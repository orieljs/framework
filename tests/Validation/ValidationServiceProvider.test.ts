import { ValidationFactory as ValidationFactoryToken } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Application } from '@orieljs/foundation'
import { ValidationFactoryImpl, ValidationServiceProvider, Validator } from '@orieljs/validation'
import { afterEach, expect, test } from 'vitest'

afterEach(() => Container.setInstance(undefined))

test('registers a ValidationFactory singleton', async () => {
  const app = new Application('/tmp/oriel-validation-test')
  await app.register(ValidationServiceProvider)
  await app.boot()

  const factory = app.make(ValidationFactoryToken)
  expect(factory).toBeInstanceOf(ValidationFactoryImpl)
  expect(app.make(ValidationFactoryToken)).toBe(factory) // singleton
})

test('the factory actually validates, resolved through a real Application', async () => {
  const app = new Application('/tmp/oriel-validation-test')
  await app.register(ValidationServiceProvider)
  await app.boot()
  Container.setInstance(app)

  const validator = Validator.make({ name: 'Ann' }, { name: 'required|string' })
  expect(await validator.passes()).toBe(true)

  const failing = Validator.make({}, { name: 'required' })
  expect(await failing.fails()).toBe(true)
  expect(failing.errors().first('name')).toBe('The name field is required.')
})
