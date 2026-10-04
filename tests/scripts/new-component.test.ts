import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'

const script = join(import.meta.dirname, '../../scripts/new-component.mjs')
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})
function tempRoot() {
  const dir = mkdtempSync(join(tmpdir(), 'oriel-'))
  dirs.push(dir)
  return dir
}
const run = (root: string, ...args: string[]) =>
  execFileSync('node', [script, ...args], { env: { ...process.env, ORIEL_ROOT: root }, stdio: 'pipe' })

test('creates a component package with workspace deps', () => {
  const root = tempRoot()
  run(root, 'Cache', '@orieljs/contracts', '@orieljs/support')
  const pkg = JSON.parse(readFileSync(join(root, 'src/Oriel/Cache/package.json'), 'utf8'))
  expect(pkg.name).toBe('@orieljs/cache')
  expect(pkg.type).toBe('module')
  expect(pkg.exports['.']['oriel-source']).toBe('./index.ts')
  expect(pkg.dependencies).toEqual({ '@orieljs/contracts': 'workspace:*', '@orieljs/support': 'workspace:*' })
  expect(existsSync(join(root, 'src/Oriel/Cache/tsup.config.ts'))).toBe(true)
  expect(existsSync(join(root, 'src/Oriel/Cache/index.ts'))).toBe(true)
  expect(existsSync(join(root, 'tests/Cache'))).toBe(true)
})

test('a two-word name becomes a kebab-case package name', () => {
  const root = tempRoot()
  run(root, 'InertiaReact', '@orieljs/inertia-client')
  const pkg = JSON.parse(readFileSync(join(root, 'src/Oriel/InertiaReact/package.json'), 'utf8'))
  expect(pkg.name).toBe('@orieljs/inertia-react')
  expect(pkg.repository.directory).toBe('src/Oriel/InertiaReact')
  expect(existsSync(join(root, 'tests/InertiaReact'))).toBe(true)
})

test('new packages are publishable and share the framework version', () => {
  const root = tempRoot()
  mkdirSync(join(root, 'src/Oriel/Framework'), { recursive: true })
  writeFileSync(join(root, 'src/Oriel/Framework/package.json'), JSON.stringify({ name: '@orieljs/framework', version: '0.1.0-alpha.3' }))
  run(root, 'Cache')
  const pkg = JSON.parse(readFileSync(join(root, 'src/Oriel/Cache/package.json'), 'utf8'))
  expect(pkg.version).toBe('0.1.0-alpha.3')
  expect(pkg.description).toBe('The Oriel Cache component.')
  expect(pkg.repository).toEqual({ type: 'git', url: 'git+https://github.com/orieljs/framework.git', directory: 'src/Oriel/Cache' })
  expect(pkg.homepage).toBe('https://orieljs.vercel.app')
  expect(pkg.engines).toEqual({ node: '>=22' })
  expect(pkg.types).toBe('./dist/index.d.ts')
  expect(pkg.files).toEqual(['dist', 'LICENSE', 'NOTICE'])
  expect(pkg.scripts.build).toBe('tsup && node ../../../scripts/copy-license.mjs')
  expect(pkg.publishConfig).toEqual({ access: 'public', exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } } })
})

test('without a Framework package the version starts at 0.0.0', () => {
  const root = tempRoot()
  run(root, 'Cache')
  expect(JSON.parse(readFileSync(join(root, 'src/Oriel/Cache/package.json'), 'utf8')).version).toBe('0.0.0')
})

test('rejects non-StudlyCase names', () => {
  const root = tempRoot()
  expect(() => run(root, 'cache')).toThrow()
})

test('refuses to overwrite an existing component', () => {
  const root = tempRoot()
  mkdirSync(join(root, 'src/Oriel/Cache'), { recursive: true })
  expect(() => run(root, 'Cache')).toThrow()
})

test('registers the component as a root devDependency', () => {
  const root = tempRoot()
  writeFileSync(
    join(root, 'package.json'),
    JSON.stringify({ name: 'root', devDependencies: { vitest: '5.0.1' } }, null, 2) + '\n'
  )
  run(root, 'Cache')
  const rootPkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  expect(rootPkg.devDependencies).toEqual({ '@orieljs/cache': 'workspace:*', vitest: '5.0.1' })
  // Verify sorted order
  const keys = Object.keys(rootPkg.devDependencies)
  expect(keys).toEqual([...keys].sort())
})
