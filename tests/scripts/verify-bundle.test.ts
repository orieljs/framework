import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const script = join(import.meta.dirname, '../../scripts/verify-framework-bundle.mjs')

const EXPORTS = { '.': { types: './dist/index.d.ts', import: './dist/index.js' } }

function fixture(
  files: Record<string, string>,
  dependencies: Record<string, string> = { dotenv: '18.0.3' },
  exports: Record<string, Record<string, string>> = EXPORTS,
) {
  const dir = mkdtempSync(join(tmpdir(), 'oriel-bundle-'))
  mkdirSync(join(dir, 'dist'))
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@orieljs/framework', dependencies, publishConfig: { exports } }))
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, 'dist', name), content)
  return dir
}

const run = (dir: string) => execFileSync('node', [script, dir], { stdio: 'pipe', encoding: 'utf8' })

test('passes a self-contained bundle that only imports declared deps and node builtins', () => {
  const dir = fixture({
    'index.js': `import { parse } from 'dotenv'\nimport { join } from 'node:path'\nimport fs from 'fs'\nimport { x } from './chunk-A.js'\n`,
    'chunk-A.js': `export const x = 1\n`,
    'index.d.ts': `export { Thing } from './types'\nexport declare const a: string\n`,
    'types.d.ts': `export declare class Thing {}\n`,
  })
  expect(run(dir)).toMatch(/self-contained/)
})

test('fails when the bundle still imports another @orieljs package', () => {
  const dir = fixture({ 'index.js': `export { Container } from "@orieljs/container"\n`, 'index.d.ts': '' })
  expect(() => run(dir)).toThrow(/@orieljs\/container/)
})

test('fails when type declarations import another @orieljs package', () => {
  const dir = fixture({ 'index.js': ``, 'index.d.ts': `import type { Token } from '@orieljs/contracts'\n` })
  expect(() => run(dir)).toThrow(/@orieljs\/contracts/)
})

test('fails on dynamic imports of undeclared packages', () => {
  const dir = fixture({ 'index.js': `const m = await import('pino')\n`, 'index.d.ts': '' })
  expect(() => run(dir)).toThrow(/pino/)
})

test('fails when dist is missing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'oriel-bundle-'))
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@orieljs/framework' }))
  expect(() => run(dir)).toThrow(/Run pnpm build/)
})

test('fails when a declaration file points at a relative module that is not in dist', () => {
  const dir = fixture({ 'index.js': ``, 'index.d.ts': `export { Container } from './Container'\n` })
  expect(() => run(dir)).toThrow(/\.\/Container.*not in dist/)
})

test('fails when a JS file imports a missing chunk', () => {
  const dir = fixture({ 'index.js': `import { x } from './chunk-GONE.js'\n`, 'index.d.ts': '' })
  expect(() => run(dir)).toThrow(/chunk-GONE/)
})

test('fails when an export target (e.g. the types entry) was not built', () => {
  const dir = fixture({ 'index.js': `export const a = 1\n` })
  expect(() => run(dir)).toThrow(/index\.d\.ts.*missing/)
})
