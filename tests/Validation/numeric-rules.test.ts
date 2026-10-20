import { builtinRules, ValidatorImpl } from '@orieljs/validation'
import { describe, expect, test } from 'vitest'

const passes = (data: Record<string, unknown>, rules: Record<string, unknown>) => new ValidatorImpl(data, rules as never, {}, {}, builtinRules).passes()
const one = (value: unknown, rule: string) => passes({ field: value }, { field: rule })

const errors = async (data: Record<string, unknown>, rules: Record<string, unknown>) => {
  const validator = new ValidatorImpl(data, rules as never, {}, {}, builtinRules)
  await validator.passes()
  return validator.errors().toObject()
}

describe('decimal, digits_between, max_digits, min_digits and multiple_of', () => {
  test('decimal:2 is exactly two places, decimal:1,3 between one and three', async () => {
    expect(await one('1.50', 'decimal:2')).toBe(true)
    expect(await one('1.5', 'decimal:2')).toBe(false)
    expect(await one(1.5, 'decimal:2')).toBe(false)
    expect(await one('1.5', 'decimal:1,3')).toBe(true)
    expect(await one('-1.555', 'decimal:1,3')).toBe(true)
    expect(await one('1', 'decimal:1,3')).toBe(false)
    expect(await one('abc', 'decimal:0,2')).toBe(false)
    expect(await errors({ price: '1.5' }, { price: 'decimal:2' })).toEqual({ price: ['The price field must have 2 decimal places.'] })
    expect(await errors({ price: '1' }, { price: 'decimal:1,3' })).toEqual({ price: ['The price field must have 1-3 decimal places.'] })
  })

  test('decimal counts no places for a whole number or a bare dot, and fails an exponent', async () => {
    expect(await one('123', 'decimal:0')).toBe(true)
    expect(await one('1.', 'decimal:0')).toBe(true)
    expect(await one('.25', 'decimal:2')).toBe(true)
    expect(await one(' +1.25 ', 'decimal:2')).toBe(true)
    expect(await one('1e5', 'decimal:0,2')).toBe(false)
    expect(await one('1.5e5', 'decimal:1')).toBe(false)
  })

  test('decimal answers a long number with an exponent at once', async () => {
    const started = performance.now()
    expect(await one(`${'1'.repeat(60_000)}e5`, 'decimal:2')).toBe(false)
    expect(await one(`${'1'.repeat(60_000)}.5e5`, 'decimal:0,2')).toBe(false)
    expect(performance.now() - started).toBeLessThan(1000)
  }, 30_000)

  test('digits_between, max_digits and min_digits count the digits of a number made only of digits', async () => {
    expect(await one('1234', 'digits_between:4,6')).toBe(true)
    expect(await one(123456, 'digits_between:4,6')).toBe(true)
    expect(await one('123', 'digits_between:4,6')).toBe(false)
    expect(await one('12a4', 'digits_between:4,6')).toBe(false)
    expect(await one('-1234', 'digits_between:4,6')).toBe(false)
    expect(await one('123', 'max_digits:3')).toBe(true)
    expect(await one('1234', 'max_digits:3')).toBe(false)
    expect(await one('12', 'min_digits:3')).toBe(false)
    expect(await errors({ pin: '12' }, { pin: 'digits_between:4,6' })).toEqual({ pin: ['The pin field must be between 4 and 6 digits.'] })
    expect(await errors({ pin: '1234' }, { pin: 'max_digits:3' })).toEqual({ pin: ['The pin field must not have more than 3 digits.'] })
    expect(await errors({ pin: '12' }, { pin: 'min_digits:3' })).toEqual({ pin: ['The pin field must have at least 3 digits.'] })
  })

  test('multiple_of works in decimals, so 0.3 is a multiple of 0.1', async () => {
    expect(await one('0.3', 'multiple_of:0.1')).toBe(true)
    expect(await one(15, 'multiple_of:5')).toBe(true)
    expect(await one('16', 'multiple_of:5')).toBe(false)
    expect(await one('0', 'multiple_of:5')).toBe(true)
    expect(await one('5', 'multiple_of:0')).toBe(false)
    expect(await one('1e3', 'multiple_of:250')).toBe(true)
    expect(await one('x', 'multiple_of:5')).toBe(false)
    expect(await errors({ qty: 7 }, { qty: 'multiple_of:5' })).toEqual({ qty: ['The qty field must be a multiple of 5.'] })
  })

  test('multiple_of reads exponents up to 1000 either way, as Laravel does, and fails past them', async () => {
    expect(await one('1e1000', 'multiple_of:5')).toBe(true)
    expect(await one('5e-1000', 'multiple_of:1E-1000')).toBe(true)
    expect(await one('1e2000', 'multiple_of:5')).toBe(false)
    expect(await one('1e-1001', 'multiple_of:5')).toBe(false)
    expect(await one('5', 'multiple_of:1e1001')).toBe(false)
  })

  test('multiple_of answers a huge exponent at once, without throwing', async () => {
    expect(await one('1e1000000000', 'multiple_of:5')).toBe(false)
    expect(await one('1e-1000000000', 'multiple_of:5')).toBe(false)
    expect(await one('5', 'multiple_of:1e1000000000')).toBe(false)
  })
})

describe('gt, gte, lt and lte', () => {
  test('against a number: only a numeric value compares, as in Laravel', async () => {
    expect(await one('10', 'gt:5')).toBe(true)
    expect(await one(5, 'gt:5')).toBe(false)
    expect(await one(5, 'gte:5')).toBe(true)
    expect(await one('4.5', 'lt:5')).toBe(true)
    expect(await one(5, 'lte:5')).toBe(true)
    expect(await one('abcdefgh', 'gt:5')).toBe(false)
    expect(await one(['a', 'b', 'c', 'd', 'e', 'f'], 'gt:5')).toBe(false)
  })

  test('against another field: numbers by value, text by length, lists by count; different kinds fail', async () => {
    expect(await passes({ price: '10', cost: '9.5' }, { price: 'numeric|gt:cost' })).toBe(true)
    expect(await passes({ price: 9, cost: 9.5 }, { price: 'gt:cost' })).toBe(false)
    expect(await passes({ a: 'abc', b: 'ab' }, { a: 'gt:b' })).toBe(true)
    expect(await passes({ a: [1, 2, 3], b: [1] }, { a: 'gt:b' })).toBe(true)
    expect(await passes({ a: [1], b: [1] }, { a: 'gte:b' })).toBe(true)
    expect(await passes({ a: 'abc', b: [1] }, { a: 'gt:b' })).toBe(false)
    expect(await passes({ a: 'ab', b: 'abc' }, { a: 'lt:b' })).toBe(true)
    expect(await passes({ a: 'abcd', b: 'abc' }, { a: 'lte:b' })).toBe(false)
  })

  test("the messages, per kind, as Laravel's", async () => {
    expect(await errors({ price: '5', cost: '9.5' }, { price: 'numeric|gt:cost' })).toEqual({ price: ['The price field must be greater than 9.5.'] })
    expect(await errors({ qty: 3 }, { qty: 'gt:5' })).toEqual({ qty: ['The qty field must be greater than 5.'] })
    expect(await errors({ qty: 3 }, { qty: 'gte:5' })).toEqual({ qty: ['The qty field must be greater than or equal to 5.'] })
    expect(await errors({ qty: 7 }, { qty: 'lt:5' })).toEqual({ qty: ['The qty field must be less than 5.'] })
    expect(await errors({ qty: 7 }, { qty: 'lte:5' })).toEqual({ qty: ['The qty field must be less than or equal to 5.'] })
    expect(await errors({ a: 'a', b: 'ab' }, { a: 'gt:b' })).toEqual({ a: ['The a field must be greater than 2 characters.'] })
    expect(await errors({ a: [1], b: [1, 2] }, { a: 'gt:b' })).toEqual({ a: ['The a field must have more than 2 items.'] })
    expect(await errors({ a: [1, 2, 3], b: [1, 2] }, { a: 'lte:b' })).toEqual({ a: ['The a field must not have more than 2 items.'] })
  })

  test('a field named under a wildcard is the same row', async () => {
    const data = { items: [{ min: 1, max: 5 }, { min: 6, max: 2 }] }
    expect(Object.keys(await errors(data, { 'items.*.max': 'numeric|gte:items.*.min' }))).toEqual(['items.1.max'])
  })
})

describe('strict integer, numeric and boolean', () => {
  test('refuse the text of a number, and 0 and 1 for a boolean', async () => {
    expect(await one(5, 'integer:strict')).toBe(true)
    expect(await one('5', 'integer:strict')).toBe(false)
    expect(await one(5.5, 'integer:strict')).toBe(false)
    expect(await one(5.5, 'numeric:strict')).toBe(true)
    expect(await one('5.5', 'numeric:strict')).toBe(false)
    expect(await one(Number.NaN, 'numeric:strict')).toBe(false)
    expect(await one(true, 'boolean:strict')).toBe(true)
    expect(await one(false, 'boolean:strict')).toBe(true)
    expect(await one(1, 'boolean:strict')).toBe(false)
    expect(await one('1', 'boolean:strict')).toBe(false)
    expect(await one('5', 'integer')).toBe(true)
  })
})

test('decimal makes the size rules measure the number, as numeric and integer do', async () => {
  expect(await one('9.99', 'decimal:0,2|max:10')).toBe(true)
  expect(await errors({ price: '10.5' }, { price: 'decimal:0,2|max:10' })).toEqual({ price: ['The price field must not be greater than 10.'] })
})
