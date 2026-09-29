import { ValidationFactoryImpl } from '@orieljs/validation'
import { describe, expect, test } from 'vitest'

describe('make', () => {
  test('returns a working Validator wired to the builtin rules', async () => {
    const factory = new ValidationFactoryImpl()
    const validator = factory.make({ name: 'Ann' }, { name: 'required|string' })
    expect(await validator.passes()).toBe(true)
  })

  test('messages/attributes default to {} when omitted', async () => {
    const factory = new ValidationFactoryImpl()
    const validator = factory.make({}, { name: 'required' })
    await validator.fails()
    expect(validator.errors().first('name')).toBe('The name field is required.')
  })
})

describe('extend', () => {
  test('registers a custom string rule usable by name', async () => {
    const factory = new ValidationFactoryImpl()
    factory.extend('uppercase', (_attribute, value) => typeof value === 'string' && value === value.toUpperCase())
    const failing = factory.make({ code: 'abc' }, { code: 'uppercase' })
    expect(await failing.fails()).toBe(true)
    const passing = factory.make({ code: 'ABC' }, { code: 'uppercase' })
    expect(await passing.passes()).toBe(true)
  })

  test('uses the given default message, substituting :attribute', async () => {
    const factory = new ValidationFactoryImpl()
    factory.extend('uppercase', () => false, ':attribute must be uppercase')
    const v = factory.make({ code: 'abc' }, { code: 'uppercase' })
    await v.fails()
    expect(v.errors().first('code')).toBe('code must be uppercase')
  })

  test('falls back to a generic message when none is given', async () => {
    const factory = new ValidationFactoryImpl()
    factory.extend('always_fails', () => false)
    const v = factory.make({ x: 1 }, { x: 'always_fails' })
    await v.fails()
    expect(v.errors().first('x')).toBe('The x field is invalid.')
  })

  test('the callback receives (attribute, value, parameters, data)', async () => {
    const factory = new ValidationFactoryImpl()
    let seen: unknown[] = []
    factory.extend('spy', (attribute, value, parameters, data) => {
      seen = [attribute, value, parameters, data]
      return true
    })
    const v = factory.make({ x: 1, y: 2 }, { x: 'spy:a,b' })
    await v.passes()
    expect(seen).toEqual(['x', 1, ['a', 'b'], { x: 1, y: 2 }])
  })

  test('an extended rule is only visible on Validators made after extend() (and on those made before, since the registry is read live)', async () => {
    const factory = new ValidationFactoryImpl()
    const before = factory.make({ x: 1 }, { x: 'late_rule' })
    factory.extend('late_rule', () => true)
    // before was built with the registry snapshot at make()-time — extend() after make() does not retroactively
    // register for an already-built Validator, since make() copies the registry. This documents that boundary.
    await expect(before.passes()).rejects.toThrow(/late_rule/)
  })
})
