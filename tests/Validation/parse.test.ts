import { expandWildcardKeys, isEmptyValue, isUploadedFileLike, parseRuleSpec } from '@orieljs/validation'
import { describe, expect, test } from 'vitest'

describe('parseRuleSpec', () => {
  test('splits a pipe-delimited string into named rules with parameters', () => {
    expect(parseRuleSpec('required|string|max:255')).toEqual([
      { kind: 'named', name: 'required', parameters: [] },
      { kind: 'named', name: 'string', parameters: [] },
      { kind: 'named', name: 'max', parameters: ['255'] },
    ])
  })

  test('splits comma-separated parameters, except for regex', () => {
    expect(parseRuleSpec('in:a,b,c')).toEqual([{ kind: 'named', name: 'in', parameters: ['a', 'b', 'c'] }])
    expect(parseRuleSpec('regex:/^[a-z,]+$/i')).toEqual([
      { kind: 'named', name: 'regex', parameters: ['/^[a-z,]+$/i'] },
    ])
  })

  test('an array mixing rule strings and ValidationRule objects', () => {
    const custom = { validate: () => {} }
    const parsed = parseRuleSpec(['required', custom])
    expect(parsed).toEqual([
      { kind: 'named', name: 'required', parameters: [] },
      { kind: 'object', rule: custom },
    ])
  })

  test('a bare rule name with no colon has empty parameters', () => {
    expect(parseRuleSpec('nullable')).toEqual([{ kind: 'named', name: 'nullable', parameters: [] }])
  })
})

describe('isEmptyValue (Laravel\'s "required" definition of empty)', () => {
  test('null, undefined and empty string are empty', () => {
    expect(isEmptyValue(null)).toBe(true)
    expect(isEmptyValue(undefined)).toBe(true)
    expect(isEmptyValue('')).toBe(true)
  })

  test('an empty array is empty; a non-empty array is not', () => {
    expect(isEmptyValue([])).toBe(true)
    expect(isEmptyValue([0])).toBe(false)
  })

  test('false and 0 are NOT empty', () => {
    expect(isEmptyValue(false)).toBe(false)
    expect(isEmptyValue(0)).toBe(false)
  })
})

describe('isUploadedFileLike', () => {
  test('duck-types an UploadedFile by its distinctive members', () => {
    expect(isUploadedFileLike({ clientName: 'a.png', arrayBuffer: async () => new ArrayBuffer(0) })).toBe(true)
    expect(isUploadedFileLike('a.png')).toBe(false)
    expect(isUploadedFileLike(null)).toBe(false)
    expect(isUploadedFileLike({})).toBe(false)
  })
})

describe('expandWildcardKeys (Review Focus #4: concrete paths, not the literal pattern)', () => {
  test('a plain key with no wildcard is returned as-is', () => {
    expect(expandWildcardKeys('email', {})).toEqual(['email'])
  })

  test('expands against an array', () => {
    const data = { items: [{ name: 'a' }, { name: 'b' }] }
    expect(expandWildcardKeys('items.*.name', data)).toEqual(['items.0.name', 'items.1.name'])
  })

  test('expands a bare trailing wildcard against the array itself', () => {
    expect(expandWildcardKeys('tags.*', { tags: ['a', 'b', 'c'] })).toEqual(['tags.0', 'tags.1', 'tags.2'])
  })

  test('a missing or non-iterable container expands to nothing', () => {
    expect(expandWildcardKeys('items.*.name', {})).toEqual([])
    expect(expandWildcardKeys('items.*.name', { items: 'not-an-array' })).toEqual([])
    expect(expandWildcardKeys('items.*.name', { items: [] })).toEqual([])
  })

  test('supports multiple wildcards (nested arrays)', () => {
    const data = { rows: [{ cells: ['a', 'b'] }, { cells: ['c'] }] }
    expect(expandWildcardKeys('rows.*.cells.*', data)).toEqual(['rows.0.cells.0', 'rows.0.cells.1', 'rows.1.cells.0'])
  })

  test('also expands against a plain object (associative wildcard)', () => {
    const data = { people: { alice: { age: 30 }, bob: { age: 40 } } }
    expect(expandWildcardKeys('people.*.age', data)).toEqual(['people.alice.age', 'people.bob.age'])
  })
})
