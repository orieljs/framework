import { generateRecoveryCodes, normalizeCode } from '@orieljs/auth'
import { expect, test } from 'vitest'

test('eight distinct recovery codes, xxxxx-xxxxx', () => {
  const codes = generateRecoveryCodes()
  expect(codes).toHaveLength(8)
  expect(new Set(codes).size).toBe(8)
  for (const code of codes) expect(code).toMatch(/^[a-z0-9]{5}-[a-z0-9]{5}$/)
  expect(generateRecoveryCodes(3)).toHaveLength(3)
})

test('codes are read leniently', () => {
  expect(normalizeCode(' 123-456 ')).toBe('123456')
  expect(normalizeCode('123 456')).toBe('123456')
  expect(normalizeCode('AB12C-DE34F')).toBe('ab12cde34f')
})
