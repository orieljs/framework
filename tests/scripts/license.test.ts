import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const packages = readdirSync('src/Oriel', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => join('src/Oriel', d.name))

test('every published package ships LICENSE and NOTICE and says Apache-2.0', () => {
  for (const dir of packages) {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    if (pkg.private) continue
    expect(pkg.license, dir).toBe('Apache-2.0')
    expect(pkg.files, dir).toEqual(expect.arrayContaining(['dist', 'LICENSE', 'NOTICE']))
    expect(pkg.scripts?.build ?? '', dir).toContain('copy-license')
  }
})

test('the READMEs name the license and link the trademark policy', () => {
  const readme = readFileSync('README.md', 'utf8')
  expect(readme).toMatch(/Apache[- ]2\.0/)
  expect(readme).toContain('TRADEMARKS.md')
})
