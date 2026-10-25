import { describe, expect, test } from 'vitest'
import { ruleSegments } from '../../src/Oriel/VSCode/core/rules'

describe('ruleSegments', () => {
  test('splits a rule string into its rules, each with its parameters and range', () => {
    expect(ruleSegments('required|string|max:255')).toEqual([
      { name: 'required', parameters: null, range: [0, 8] },
      { name: 'string', parameters: null, range: [9, 15] },
      { name: 'max', parameters: '255', range: [16, 23] },
    ])
  })

  test('splits on every |, as the validator does: a pattern with a | belongs in an array of rules', () => {
    expect(ruleSegments('regex:/a|b/')).toEqual([
      { name: 'regex', parameters: '/a', range: [0, 8] },
      { name: 'b/', parameters: null, range: [9, 11] },
    ])
  })

  test('skips empty rules, as the validator does', () => {
    expect(ruleSegments('required||string|')).toEqual([
      { name: 'required', parameters: null, range: [0, 8] },
      { name: 'string', parameters: null, range: [10, 16] },
    ])
    expect(ruleSegments('')).toEqual([])
  })
})
