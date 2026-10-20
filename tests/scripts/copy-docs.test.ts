import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, test } from 'vitest'

const script = join(import.meta.dirname, '../../scripts/copy-docs.mjs')
const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

test('copies the pages and the navigation into the current package, without the fixtures', () => {
  const pkg = mkdtempSync(join(tmpdir(), 'oriel-'))
  dirs.push(pkg)
  mkdirSync(join(pkg, 'docs'))
  writeFileSync(join(pkg, 'docs/stale.md'), '# Gone')
  execFileSync('node', [script], { cwd: pkg, stdio: 'pipe' })
  const pages = readdirSync('docs').filter((f) => f.endsWith('.md'))
  expect(pages.length).toBeGreaterThan(0)
  for (const page of pages) expect(readFileSync(join(pkg, 'docs', page), 'utf8')).toBe(readFileSync(join('docs', page), 'utf8'))
  expect(JSON.parse(readFileSync(join(pkg, 'docs/navigation.json'), 'utf8'))).toEqual(JSON.parse(readFileSync('docs/navigation.json', 'utf8')))
  expect(existsSync(join(pkg, 'docs/fixtures'))).toBe(false)
  expect(existsSync(join(pkg, 'docs/stale.md'))).toBe(false)
})

test('the framework package builds and ships its docs', () => {
  const pkg = JSON.parse(readFileSync('src/Oriel/Framework/package.json', 'utf8'))
  expect(pkg.files).toContain('docs')
  expect(pkg.scripts.build).toMatch(/copy-license\.mjs && node \.\.\/\.\.\/\.\.\/scripts\/copy-docs\.mjs$/)
  const build = JSON.parse(readFileSync('turbo.json', 'utf8')).tasks['@orieljs/framework#build']
  expect(build.outputs).toEqual(expect.arrayContaining(['dist/**', 'docs/**']))
  expect(build.inputs).toEqual(expect.arrayContaining(['$TURBO_DEFAULT$', '$TURBO_ROOT$/docs/**']))
  expect(readFileSync('.gitignore', 'utf8').split('\n')).toContain('src/Oriel/Framework/docs/')
})
