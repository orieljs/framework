import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const source = readFileSync(new URL('../../src/Oriel/Framework/index.ts', import.meta.url), 'utf8')

test('the framework index uses explicit re-exports only', () => {
  expect(source).not.toMatch(/export \*/)
})

test('internal helpers are not re-exported', () => {
  for (const name of ['makeRedisClient', 'mimeFromExtension', 'buildQuery', 'CommandIo', 'ConnectionConfig', 'parseSetCookie', 'SHOULD_QUEUE']) {
    expect(source).not.toMatch(new RegExp(`\\b${name}\\b`))
  }
})
