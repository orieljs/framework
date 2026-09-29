import { builtinRules } from '@orieljs/validation'
import type { RuleContext } from '@orieljs/validation'
import { describe, expect, test } from 'vitest'

function ctx(partial: Partial<RuleContext>): RuleContext {
  return { attribute: 'field', value: undefined, parameters: [], data: {}, ruleNames: [], ...partial }
}

describe('required', () => {
  test('fails on null, undefined and empty string; passes otherwise', async () => {
    expect(await builtinRules.required!.validate(ctx({ value: null }))).toBe(false)
    expect(await builtinRules.required!.validate(ctx({ value: undefined }))).toBe(false)
    expect(await builtinRules.required!.validate(ctx({ value: '' }))).toBe(false)
    expect(await builtinRules.required!.validate(ctx({ value: 'x' }))).toBe(true)
    expect(await builtinRules.required!.validate(ctx({ value: 0 }))).toBe(true)
    expect(await builtinRules.required!.validate(ctx({ value: false }))).toBe(true)
  })

  test('is marked implicit (runs under nullable — Review Focus #5)', () => {
    expect(builtinRules.required!.implicit).toBe(true)
  })
})

describe('required_if', () => {
  test('required only when the other field equals one of the given values', async () => {
    const rule = builtinRules.required_if!
    const data = { type: 'company' }
    expect(await rule.validate(ctx({ value: undefined, parameters: ['type', 'company'], data }))).toBe(false)
    expect(await rule.validate(ctx({ value: 'Acme', parameters: ['type', 'company'], data }))).toBe(true)
    expect(await rule.validate(ctx({ value: undefined, parameters: ['type', 'person'], data }))).toBe(true)
  })
})

describe('required_unless', () => {
  test('required unless the other field equals one of the given values', async () => {
    const rule = builtinRules.required_unless!
    const data = { type: 'guest' }
    expect(await rule.validate(ctx({ value: undefined, parameters: ['type', 'guest'], data }))).toBe(true)
    expect(await rule.validate(ctx({ value: undefined, parameters: ['type', 'member'], data }))).toBe(false)
  })
})

describe('required_with / required_with_all', () => {
  test('required_with: required if ANY of the given fields is present', async () => {
    const rule = builtinRules.required_with!
    const data = { first_name: 'Ann' }
    expect(await rule.validate(ctx({ value: undefined, parameters: ['first_name', 'last_name'], data }))).toBe(false)
    expect(await rule.validate(ctx({ value: undefined, parameters: ['last_name'], data }))).toBe(true)
  })

  test('required_with_all: required only if ALL of the given fields are present', async () => {
    const rule = builtinRules.required_with_all!
    const data: Record<string, unknown> = { first_name: 'Ann' }
    expect(await rule.validate(ctx({ value: undefined, parameters: ['first_name', 'last_name'], data }))).toBe(true)
    data.last_name = 'Lee'
    expect(await rule.validate(ctx({ value: undefined, parameters: ['first_name', 'last_name'], data }))).toBe(false)
  })
})

describe('required_without / required_without_all', () => {
  test('required_without: required if ANY of the given fields is missing', async () => {
    const rule = builtinRules.required_without!
    const data = { first_name: 'Ann' }
    expect(await rule.validate(ctx({ value: undefined, parameters: ['first_name', 'last_name'], data }))).toBe(false)
  })

  test('required_without_all: required only if ALL of the given fields are missing', async () => {
    const rule = builtinRules.required_without_all!
    expect(await rule.validate(ctx({ value: undefined, parameters: ['a', 'b'], data: {} }))).toBe(false)
    expect(await rule.validate(ctx({ value: 'present', parameters: ['a', 'b'], data: {} }))).toBe(true)
  })
})
