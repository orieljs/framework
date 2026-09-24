import { env } from '@orieljs/config'
import { afterEach, expect, test } from 'vitest'

const keys: string[] = []
const set = (k: string, v: string) => { keys.push(k); process.env[k] = v }
afterEach(() => { for (const k of keys.splice(0)) delete process.env[k] })

test.each([
  ['true', true], ['(true)', true], ['TRUE', true],
  ['false', false], ['(false)', false],
  ['null', null], ['(null)', null],
  ['empty', ''], ['(empty)', ''],
  ['plain', 'plain'], ['0', '0'],
] as const)('casts %j → %j', (raw, expected) => {
  set('ORIEL_T', raw)
  expect(env('ORIEL_T')).toBe(expected)
})

test('missing → default (value or callback); empty string is a real value', () => {
  expect(env('ORIEL_MISSING', 'd')).toBe('d')
  expect(env('ORIEL_MISSING', () => 'lazy')).toBe('lazy')
  expect(env('ORIEL_MISSING')).toBeUndefined()
  set('ORIEL_EMPTY', '')
  expect(env('ORIEL_EMPTY', 'd')).toBe('')
})

test('strips one pair of surrounding quotes', () => {
  set('ORIEL_Q', '"quoted"')
  expect(env('ORIEL_Q')).toBe('quoted')
})
