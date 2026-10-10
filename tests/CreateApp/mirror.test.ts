import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, test } from 'vitest'

const root = join(import.meta.dirname, '../..')
const dir = mkdtempSync(join(tmpdir(), 'oriel-mirror-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

test('mirror-skeleton writes base into a checkout of orieljs/oriel', () => {
  const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' })
  git('init', '--quiet')
  writeFileSync(join(dir, 'old.ts'), 'gone')
  writeFileSync(join(dir, 'pnpm-lock.yaml'), 'lockfileVersion: 9.0\n')
  writeFileSync(join(dir, 'notes.txt'), 'untracked')
  git('add', 'old.ts', 'pnpm-lock.yaml')

  const out = execFileSync(process.execPath, [join(root, 'scripts/mirror-skeleton.mjs'), dir], { encoding: 'utf8' })
  const { version } = JSON.parse(readFileSync(join(root, 'src/Oriel/Framework/package.json'), 'utf8'))
  expect(out).toContain(`@orieljs/framework ^${version}`)
  expect(out).toContain('Removed: old.ts')

  expect(existsSync(join(dir, 'old.ts'))).toBe(false)
  expect(readFileSync(join(dir, 'pnpm-lock.yaml'), 'utf8')).toBe('lockfileVersion: 9.0\n')
  expect(existsSync(join(dir, 'notes.txt'))).toBe(true)
  expect(existsSync(join(dir, 'storage/logs/.gitignore'))).toBe(true)
  expect(existsSync(join(dir, '_gitignore'))).toBe(false)
  expect(readFileSync(join(dir, '.gitignore'), 'utf8')).toContain('/types/routes.d.ts')
  expect(readFileSync(join(dir, 'LICENSE'), 'utf8')).toBe(readFileSync(join(root, 'LICENSE'), 'utf8'))
  expect(existsSync(join(dir, 'NOTICE'))).toBe(true)
  expect(readFileSync(join(dir, 'pnpm-workspace.yaml'), 'utf8')).toBe('allowBuilds:\n  esbuild: true\n  better-sqlite3: false\n')
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  expect(Object.keys(pkg).slice(0, 4)).toEqual(['name', 'private', 'type', 'license'])
  expect(pkg.license).toBe('Apache-2.0')
  expect(pkg.dependencies['@orieljs/framework']).toBe(`^${version}`)
  expect(JSON.stringify(pkg)).not.toContain('catalog:')
  expect(existsSync(join(dir, 'layer.json'))).toBe(false)
})

test('it refuses a folder that is not a git checkout', () => {
  const plain = mkdtempSync(join(tmpdir(), 'oriel-plain-'))
  try {
    expect(() => execFileSync(process.execPath, [join(root, 'scripts/mirror-skeleton.mjs'), plain], { stdio: 'pipe' })).toThrow(/is not a git checkout/)
  } finally {
    rmSync(plain, { recursive: true, force: true })
  }
})

test('it refuses the framework repository, whose tracked files it would delete', () => {
  const framework = mkdtempSync(join(tmpdir(), 'oriel-framework-'))
  try {
    execFileSync('git', ['-C', framework, 'init', '--quiet'])
    mkdirSync(join(framework, 'src/Oriel/Support'), { recursive: true })
    writeFileSync(join(framework, 'src/Oriel/Support/index.ts'), 'kept')
    execFileSync('git', ['-C', framework, 'add', '.'])
    expect(() => execFileSync(process.execPath, [join(root, 'scripts/mirror-skeleton.mjs'), framework], { stdio: 'pipe' })).toThrow(/holds src\/Oriel/)
    expect(readFileSync(join(framework, 'src/Oriel/Support/index.ts'), 'utf8')).toBe('kept')
    expect(existsSync(join(framework, 'package.json'))).toBe(false)
  } finally {
    rmSync(framework, { recursive: true, force: true })
  }
})
