import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, test } from 'vitest'

const root = join(import.meta.dirname, '../../src/Oriel')
const folders = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)

interface Manifest {
  name: string
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
}

/** @orieljs/framework is published as one self-contained bundle (like laravel/framework): it inlines the other components. */
const BUNDLER = 'Framework'

/** '@scope/pkg/sub' -> '@scope/pkg', 'pkg/sub' -> 'pkg'. */
const packageOf = (specifier: string) => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/')

/**
 * Package source files. Tests are excluded, and so is tsup.config.ts: it is build tooling run from the
 * monorepo root, so `tsup` is a root devDependency rather than a dependency of the published package.
 */
function sourceFiles(folder: string): string[] {
  return readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts') && !/(^|\/)(dist|node_modules)\//.test(file))
    .filter((file) => !/\.test(-d)?\.ts$/.test(file) && file !== 'tsup.config.ts')
    .map((file) => join(root, folder, file))
}

/** Bare specifiers (npm and @orieljs/* packages) imported by a folder, with node: builtins and relative paths excluded. */
function importedPackages(folder: string): Set<string> {
  const found = new Set<string>()
  for (const file of sourceFiles(folder)) {
    const { importedFiles } = ts.preProcessFile(readFileSync(file, 'utf8'), true, true)
    for (const { fileName } of importedFiles) {
      if (fileName.startsWith('.') || fileName.startsWith('/') || fileName.startsWith('node:')) continue
      found.add(packageOf(fileName))
    }
  }
  return found
}

const manifest = (folder: string): Manifest => JSON.parse(readFileSync(join(root, folder, 'package.json'), 'utf8')) as Manifest

const folderOf = (name: string) => folders.find((folder) => manifest(folder).name === name)

/** npm (non-@orieljs) runtime dependencies of a component and every component it depends on, with their versions. */
function runtimeDependencies(folder: string, seen = new Set<string>()): Record<string, string> {
  if (seen.has(folder)) return {}
  seen.add(folder)
  const result: Record<string, string> = {}
  for (const [name, version] of Object.entries(manifest(folder).dependencies ?? {})) {
    if (!name.startsWith('@orieljs/')) result[name] = version
    else Object.assign(result, runtimeDependencies(folderOf(name)!, seen))
  }
  return result
}

describe('src/Oriel/Framework (bundle)', () => {
  const pkg = manifest(BUNDLER)
  const bundled = [...importedPackages(BUNDLER)].filter((name) => name.startsWith('@orieljs/'))

  test('bundles components as devDependencies, never as runtime dependencies', () => {
    expect(bundled.length).toBeGreaterThan(0)
    for (const name of bundled) {
      expect(pkg.devDependencies?.[name]).toBe('workspace:*')
      expect(pkg.dependencies?.[name]).toBeUndefined()
    }
  })

  test('declares exactly the npm runtime dependencies of everything it bundles', () => {
    const expected = Object.assign({}, ...bundled.map((name) => runtimeDependencies(folderOf(name)!)))
    expect(pkg.dependencies ?? {}).toEqual(expected)
  })
})

describe.each(folders.filter((folder) => folder !== BUNDLER))('src/Oriel/%s', (folder) => {
  const pkg = manifest(folder)
  const declared = new Set([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.peerDependencies ?? {})])
  const imported = importedPackages(folder)

  test('declares every package it imports', () => {
    const missing = [...imported].filter((name) => name !== pkg.name && !declared.has(name))
    expect(missing).toEqual([])
  })

  test('declares no @orieljs/* package it does not import', () => {
    const unused = [...declared].filter((name) => name.startsWith('@orieljs/') && !imported.has(name))
    expect(unused).toEqual([])
  })
})

test('finds the imports it is meant to check', () => {
  expect(importedPackages('Config')).toEqual(new Set(['@orieljs/contracts', '@orieljs/support', 'dotenv']))
})
