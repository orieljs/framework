import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

function testFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === 'node_modules' || e.name === 'fixtures' ? [] : testFiles(join(dir, e.name))) : /\.test\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [])
}

test('every test that makes a temp dir also removes it', () => {
  const offenders = testFiles('tests').filter((f) => {
    if (f.endsWith('tmp-hygiene.test.ts')) return false
    const s = readFileSync(f, 'utf8')
    return /mkdtemp/.test(s) && !/\brm(Sync)?\(/.test(s)
  })
  expect(offenders).toEqual([])
})
