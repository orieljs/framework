import { builtinRules } from '@orieljs/validation'
import type { RuleContext } from '@orieljs/validation'
import { describe, expect, test } from 'vitest'

function ctx(value: unknown): RuleContext {
  return { attribute: 'field', value, parameters: [], data: {}, ruleNames: [] }
}

describe('string', () => {
  test('passes only for strings, fails for null/undefined/number/array/object', async () => {
    expect(await builtinRules.string!.validate(ctx('x'))).toBe(true)
    expect(await builtinRules.string!.validate(ctx(''))).toBe(true)
    expect(await builtinRules.string!.validate(ctx(1))).toBe(false)
    expect(await builtinRules.string!.validate(ctx(null))).toBe(false)
    expect(await builtinRules.string!.validate(ctx(undefined))).toBe(false)
  })
})

describe('integer', () => {
  test('accepts whole numbers and numeric strings, rejects decimals and non-numeric', async () => {
    expect(await builtinRules.integer!.validate(ctx(5))).toBe(true)
    expect(await builtinRules.integer!.validate(ctx('5'))).toBe(true)
    expect(await builtinRules.integer!.validate(ctx('-5'))).toBe(true)
    expect(await builtinRules.integer!.validate(ctx(5.5))).toBe(false)
    expect(await builtinRules.integer!.validate(ctx('5.5'))).toBe(false)
    expect(await builtinRules.integer!.validate(ctx('abc'))).toBe(false)
    expect(await builtinRules.integer!.validate(ctx([5]))).toBe(false)
  })
})

describe('numeric', () => {
  test('accepts numbers and numeric strings, rejects NaN/Infinity/non-numeric/objects', async () => {
    expect(await builtinRules.numeric!.validate(ctx(5.5))).toBe(true)
    expect(await builtinRules.numeric!.validate(ctx('5.5'))).toBe(true)
    expect(await builtinRules.numeric!.validate(ctx(Number.NaN))).toBe(false)
    expect(await builtinRules.numeric!.validate(ctx('abc'))).toBe(false)
    expect(await builtinRules.numeric!.validate(ctx({}))).toBe(false)
  })
})

describe('numeric mirrors PHP is_numeric', () => {
  test('accepts decimal forms: sign, leading/trailing whitespace, bare decimals, exponents', async () => {
    for (const value of ['5', '-5', '+5', ' 5', '5 ', '5.5', '.5', '5.', '1e3', '1.5E-3', '-2e+2', 0, -1.5]) {
      expect(await builtinRules.numeric!.validate(ctx(value)), String(value)).toBe(true)
    }
  })

  test('rejects Infinity, hex/binary/octal literals, and other non-decimal strings', async () => {
    for (const value of ['Infinity', '-Infinity', '0x1F', '0b101', '0o7', '1_000', '1e', 'e3', '.', '', ' ', Infinity]) {
      expect(await builtinRules.numeric!.validate(ctx(value)), String(value)).toBe(false)
    }
  })
})

describe('boolean (Laravel\'s exact literal list, not the strings "true"/"false")', () => {
  test('accepts true/false/0/1/"0"/"1"', async () => {
    for (const value of [true, false, 0, 1, '0', '1']) {
      expect(await builtinRules.boolean!.validate(ctx(value))).toBe(true)
    }
  })
  test('rejects "true"/"false" and other values', async () => {
    expect(await builtinRules.boolean!.validate(ctx('true'))).toBe(false)
    expect(await builtinRules.boolean!.validate(ctx('false'))).toBe(false)
    expect(await builtinRules.boolean!.validate(ctx(2))).toBe(false)
  })
})

describe('array', () => {
  test('accepts arrays only', async () => {
    expect(await builtinRules.array!.validate(ctx([1, 2]))).toBe(true)
    expect(await builtinRules.array!.validate(ctx({}))).toBe(false)
    expect(await builtinRules.array!.validate(ctx('x'))).toBe(false)
  })
})

describe('registry', () => {
  test('builtinRules merges presence and type rules', () => {
    expect(Object.keys(builtinRules)).toEqual(
      expect.arrayContaining(['required', 'required_if', 'string', 'integer', 'numeric', 'boolean', 'array']),
    )
  })
})
