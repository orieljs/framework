import * as Contracts from '@orieljs/contracts'
import { token } from '@orieljs/contracts'
import { expect, test } from 'vitest'

const tokens = Object.values(Contracts).filter(
  (v) => typeof v === 'object' && v !== null && typeof (v as { id?: unknown }).id === 'symbol' && typeof (v as { description?: unknown }).description === 'string',
) as Contracts.Token<unknown>[]

test('exports tokens', () => {
  expect(tokens.length).toBeGreaterThan(0)
})

test('token descriptions are unique and namespaced', () => {
  const descriptions = tokens.map((t) => t.description)
  expect(new Set(descriptions).size).toBe(descriptions.length)
  for (const d of descriptions) expect(d).toMatch(/^[A-Z][A-Za-z]+\.[A-Z][A-Za-z]+$/)
})

test('tokens are frozen', () => {
  for (const t of tokens) expect(Object.isFrozen(t)).toBe(true)
})

test('two tokens with the same description share an id (duplicate package copies stay compatible)', () => {
  expect(token('Config.Repository').id).toBe(Contracts.ConfigRepository.id)
})
