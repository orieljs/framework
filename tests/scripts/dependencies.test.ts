import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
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
  peerDependenciesMeta?: Record<string, { optional?: boolean }>
}

/** @orieljs/framework is published as one self-contained bundle (like laravel/framework): it inlines the other components. */
const BUNDLER = 'Framework'

/**
 * create-oriel-app is a command-line tool, not a component: it bundles @clack/prompts (a devDependency, inlined by
 * tsup) and imports nothing else but node:*. Its templates/ folder is application code, never scanned here.
 */
const TOOLING = 'CreateApp'

/**
 * The VS Code extension isn't on npm: VS Code provides `vscode`, and tsup bundles everything else into one file, so
 * what it imports is a devDependency and it has no runtime dependencies.
 */
const EXTENSION = 'VSCode'

/** The untouched scaffold written by scripts/new-component.mjs: nothing has been implemented yet. */
const SCAFFOLD_INDEX = 'export {}\n'

/** '@scope/pkg/sub' -> '@scope/pkg', 'pkg/sub' -> 'pkg'. */
const packageOf = (specifier: string) => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/')

/**
 * Package source files. Tests and the apps in templates/ and fixture-app/ are excluded, and so is tsup.config.ts: it
 * is build tooling run from the monorepo root, so `tsup` is a root devDependency rather than a dependency of the
 * published package.
 */
function sourceFiles(folder: string, base = root): string[] {
  return readdirSync(join(base, folder), { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/.test(file) && !/(^|\/)(dist|node_modules|templates|fixture-app)\//.test(file))
    .filter((file) => !/\.test(-d)?\.tsx?$/.test(file) && file !== 'tsup.config.ts')
    .map((file) => join(base, folder, file))
}

/** Bare specifiers (npm and @orieljs/* packages) imported by a folder, with node: builtins and relative paths excluded. */
function importedPackages(folder: string, base = root): Set<string> {
  const found = new Set<string>()
  for (const file of sourceFiles(folder, base)) {
    const { importedFiles } = ts.preProcessFile(readFileSync(file, 'utf8'), true, true)
    for (const { fileName } of importedFiles) {
      if (fileName.startsWith('.') || fileName.startsWith('/') || fileName.startsWith('node:')) continue
      found.add(packageOf(fileName))
    }
  }
  return found
}

const manifest = (folder: string, base = root): Manifest => JSON.parse(readFileSync(join(base, folder, 'package.json'), 'utf8')) as Manifest

/**
 * A package that hasn't been implemented yet: its index.ts is still the bare scaffold from
 * scripts/new-component.mjs. It may pre-declare @orieljs/* dependencies its plan calls for, before
 * anything imports them, so it is exempt from the "declares no unused dep" check until index.ts changes.
 */
const isScaffold = (folder: string, base = root): boolean => readFileSync(join(base, folder, 'index.ts'), 'utf8') === SCAFFOLD_INDEX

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

/** The optional peers of a component and every component it depends on: drivers an app installs for itself. */
function componentPeers(folder: string, seen = new Set<string>()): Record<string, string> {
  if (seen.has(folder)) return {}
  seen.add(folder)
  const result: Record<string, string> = { ...manifest(folder).peerDependencies }
  for (const name of Object.keys(manifest(folder).dependencies ?? {})) {
    if (name.startsWith('@orieljs/')) Object.assign(result, componentPeers(folderOf(name)!, seen))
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
    // The database drivers are optional peers: an app installs the one it uses.
    // They are declared as a caret range starting at the version the components pin, so a patch release resolves.
    const peers = pkg.peerDependencies ?? {}
    const optionalPeers = Object.fromEntries(Object.entries(expected).filter(([name]) => name in peers).map(([name, version]) => [name, `^${version}`]))
    // The drivers its components declare as optional peers themselves (SQLite, S3, Blob) are the bundle's peers too.
    const driverPeers = Object.assign({}, ...bundled.map((name) => componentPeers(folderOf(name)!)))
    expect(peers).toEqual({ ...driverPeers, ...optionalPeers })
    for (const name of Object.keys(peers)) {
      expect(pkg.peerDependenciesMeta?.[name]?.optional).toBe(true)
      delete expected[name]
    }
    expect(pkg.dependencies ?? {}).toEqual(expected)
  })
})

test('create-oriel-app imports only node:* and @clack/prompts (bundled), and has no runtime dependencies', () => {
  expect([...importedPackages(TOOLING)].filter((name) => name !== '@clack/prompts')).toEqual([])
  expect(manifest(TOOLING).dependencies ?? {}).toEqual({})
  expect(manifest(TOOLING).devDependencies?.['@clack/prompts']).toBeDefined()
})

test('the VS Code extension imports only node:*, the host\'s vscode and its bundled devDependencies', () => {
  const pkg = manifest(EXTENSION)
  const bundled = [...importedPackages(EXTENSION)].filter((name) => name !== 'vscode')
  expect(bundled.filter((name) => !pkg.devDependencies?.[name])).toEqual([])
  expect(pkg.dependencies ?? {}).toEqual({})
})

describe.each(folders.filter((folder) => folder !== BUNDLER && folder !== TOOLING && folder !== EXTENSION))('src/Oriel/%s', (folder) => {
  const pkg = manifest(folder)
  const declared = new Set([...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.peerDependencies ?? {})])
  const imported = importedPackages(folder)

  test('declares every package it imports', () => {
    const missing = [...imported].filter((name) => name !== pkg.name && !declared.has(name))
    expect(missing).toEqual([])
  })

  test.skipIf(isScaffold(folder))('declares no @orieljs/* package it does not import', () => {
    const unused = [...declared].filter((name) => name.startsWith('@orieljs/') && !imported.has(name))
    expect(unused).toEqual([])
  })
})

test('finds the imports it is meant to check', () => {
  expect(importedPackages('Config')).toEqual(new Set(['@orieljs/contracts', '@orieljs/support', 'dotenv']))
})

test('reads .tsx sources too', () => {
  const dir = mkdtempSync(join(tmpdir(), 'oriel-tsx-'))
  try {
    mkdirSync(join(dir, 'Pkg'))
    writeFileSync(join(dir, 'Pkg', 'index.ts'), "export { Link } from './Link'\n")
    writeFileSync(join(dir, 'Pkg', 'Link.tsx'), "import { router } from '@inertiajs/core'\nexport const Link = () => router\n")
    writeFileSync(join(dir, 'Pkg', 'Link.test.tsx'), "import { test } from 'vitest'\n")
    expect(importedPackages('Pkg', dir)).toEqual(new Set(['@inertiajs/core']))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('scaffold exemption', () => {
  const folder = 'Fixture'

  function fixture(indexContents: string): string {
    const dir = mkdtempSync(join(tmpdir(), 'oriel-scaffold-'))
    mkdirSync(join(dir, folder), { recursive: true })
    writeFileSync(
      join(dir, folder, 'package.json'),
      JSON.stringify({ name: '@orieljs/fixture', dependencies: { '@orieljs/contracts': 'workspace:*' } }),
    )
    writeFileSync(join(dir, folder, 'index.ts'), indexContents)
    return dir
  }

  test('an untouched scaffold is exempt from the unused-dependency check', () => {
    const dir = fixture(SCAFFOLD_INDEX)
    try {
      expect(isScaffold(folder, dir)).toBe(true)
      // @orieljs/contracts is declared but never imported: this would fail the real check if it were not exempt.
      const declared = new Set(Object.keys(manifest(folder, dir).dependencies ?? {}))
      const imported = importedPackages(folder, dir)
      const unused = [...declared].filter((name) => name.startsWith('@orieljs/') && !imported.has(name))
      expect(unused).toEqual(['@orieljs/contracts'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('the exemption stops applying once index.ts has real content', () => {
    const dir = fixture('export const x = 1\n')
    try {
      expect(isScaffold(folder, dir)).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
