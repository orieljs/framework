import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

const packages = readdirSync('src/Oriel', { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => join('src/Oriel', d.name))

test('every published package ships LICENSE, NOTICE and TRADEMARKS.md and says Apache-2.0', () => {
  for (const dir of packages) {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    if (pkg.private) continue
    expect(pkg.license, dir).toBe('Apache-2.0')
    expect(pkg.files, dir).toEqual(expect.arrayContaining(['dist', 'LICENSE', 'NOTICE', 'TRADEMARKS.md']))
    expect(pkg.scripts?.build ?? '', dir).toContain('copy-license')
  }
})

test("a cached build replays every package's LICENSE, NOTICE and TRADEMARKS.md, and a change to any rebuilds", () => {
  const turbo = JSON.parse(readFileSync('turbo.json', 'utf8')) as { globalDependencies?: string[]; tasks: Record<string, { outputs?: string[] }> }
  const builds = Object.entries(turbo.tasks).filter(([name]) => name === 'build' || name.endsWith('#build'))
  expect(builds.map(([name]) => name)).toContain('build')
  for (const [name, task] of builds) expect(task.outputs, name).toEqual(expect.arrayContaining(['dist/**', 'LICENSE', 'NOTICE', 'TRADEMARKS.md']))
  expect(turbo.globalDependencies).toEqual(expect.arrayContaining(['LICENSE', 'NOTICE', 'TRADEMARKS.md']))
})

test('every published package points npm at the website', () => {
  for (const dir of packages) {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    if (pkg.private) continue
    expect(pkg.homepage, dir).toBe('https://orieljs.vercel.app')
  }
})

test('the READMEs name the license and link the trademark policy', () => {
  const readme = readFileSync('README.md', 'utf8')
  expect(readme).toMatch(/Apache[- ]2\.0/)
  expect(readme).toContain('TRADEMARKS.md')
})

test('every package ships a README with its docs page, the license and the trademark policy', () => {
  for (const dir of packages) {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    const path = join(dir, 'README.md')
    expect(existsSync(path), path).toBe(true)
    const readme = readFileSync(path, 'utf8')
    // The VS Code extension's README is its store page, headed by its display name.
    expect(readme, path).toContain(`# ${pkg.displayName ?? pkg.name}`)
    expect(readme, path).toMatch(/^Documentation: https:\/\/orieljs\.vercel\.app\/docs\/[a-z-]+$/m)
    expect(readme, path).toContain('## License')
    expect(readme, path).toContain('TRADEMARKS.md')
    // The repository is private: a package's README links nothing in it, and names the files it ships instead.
    expect(readme, path).not.toContain('github.com/orieljs/framework')
  }
})
