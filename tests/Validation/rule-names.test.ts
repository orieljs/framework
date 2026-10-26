import { ValidationFactoryImpl } from '@orieljs/validation'
import { expect, test } from 'vitest'

test('the factory names every rule it knows: the built-in ones and those added with extend()', () => {
  const factory = new ValidationFactoryImpl()
  factory.extend('uppercase', (_attribute, value) => typeof value === 'string' && value === value.toUpperCase())
  const names = factory.ruleNames()
  expect(names).toContain('uppercase')
  expect(names).toContain('required')
  expect(names).toContain('after_or_equal')
  expect(names).toEqual([...new Set(names)].sort())
})

test("the flags the validator reads (bail, nullable, sometimes) are rule names too, for the editor's completions", () => {
  const names = new ValidationFactoryImpl().ruleNames()
  for (const flag of ['bail', 'nullable', 'sometimes']) expect(names).toContain(flag)
  expect(names).toEqual([...new Set(names)].sort())
})
