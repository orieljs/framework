import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { buildKits, composeKit, ComposeError, kitAcceptPeers, kitAllowBuilds, listFiles, mergeGitignore, readTree, writeTree, type Tree } from '../../src/Oriel/CreateApp/compose'
import { KITS } from '../../src/Oriel/CreateApp/kits'
import { installTwoFactorMigration } from '../../src/Oriel/Auth/TwoFactor/InstallCommand'
import { TWO_FACTOR_COLUMNS_MIGRATION } from '../../src/Oriel/Auth/TwoFactor/migration'

const templates = join(import.meta.dirname, '../../src/Oriel/CreateApp/templates')
const rootManifest = JSON.parse(readFileSync(join(import.meta.dirname, '../../package.json'), 'utf8')) as { devDependencies: Record<string, string> }
const catalog = rootManifest.devDependencies

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A templates folder from { 'layer/path': contents }. */
function layers(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'oriel-layers-'))
  dirs.push(dir)
  for (const [path, contents] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), contents)
  }
  return dir
}

const text = (tree: Tree, path: string) => tree.get(path)?.contents.toString('utf8')
const manifest = (tree: Tree) => JSON.parse(text(tree, 'package.json')!) as Record<string, Record<string, string>>
const compose = (dir: string, names: string[], cat: Record<string, string> = { vite: '8.3.1', typescript: '5.9.3' }) =>
  composeKit({ templates: dir, layers: names, catalog: cat, version: '1.2.3' })

describe('composition rules', () => {
  test('layers apply in order: a later file replaces an earlier one, others are kept', () => {
    const dir = layers({
      'a/package.json': '{ "name": "app" }',
      'a/routes/web.ts': 'a',
      'a/README.md': 'a',
      'b/routes/web.ts': 'b',
      'c/README.md': 'c',
    })
    const tree = compose(dir, ['a', 'b', 'c'])
    expect(text(tree, 'routes/web.ts')).toBe('b')
    expect(text(tree, 'README.md')).toBe('c')
    expect(compose(dir, ['a', 'c', 'b']).get('README.md')?.contents.toString()).toBe('c')
    expect([...tree.keys()].sort()).toEqual(['README.md', 'package.json', 'routes/web.ts'])
  })

  test('package.json fragments merge scripts and dependencies (later wins), other keys replace', () => {
    const dir = layers({
      'a/package.json': JSON.stringify({ name: 'app', private: true, scripts: { test: 'vitest run', dev: 'a' }, dependencies: { zod: '1.0.0', tsx: '1.0.0' } }),
      'b/package.json': JSON.stringify({ scripts: { dev: 'vite', build: 'vite build' }, dependencies: { tsx: '2.0.0', react: '19.0.0' }, devDependencies: { vite: 'catalog:' } }),
    })
    const pkg = manifest(compose(dir, ['a', 'b']))
    expect(pkg.scripts).toEqual({ test: 'vitest run', dev: 'vite', build: 'vite build' })
    expect(pkg.dependencies).toEqual({ react: '19.0.0', tsx: '2.0.0', zod: '1.0.0' })
    expect(Object.keys(pkg.dependencies!)).toEqual(['react', 'tsx', 'zod'])
    expect(pkg.devDependencies).toEqual({ vite: '8.3.1' })
    expect(pkg.private).toBe(true)
  })

  test('"catalog:" takes the root pin and "{{version}}" the release version', () => {
    const dir = layers({ 'a/package.json': JSON.stringify({ dependencies: { '@orieljs/framework': '^{{version}}', typescript: 'catalog:' } }) })
    expect(manifest(compose(dir, ['a'])).dependencies).toEqual({ '@orieljs/framework': '^1.2.3', typescript: '5.9.3' })
  })

  test('every @orieljs package in every kit is pinned to the release', () => {
    for (const [kit, kitLayers] of Object.entries(KITS)) {
      const tree = composeKit({ templates, layers: [...kitLayers], catalog, version: '1.2.3' })
      const written = manifest(tree)
      const ours = Object.entries({ ...written.dependencies, ...written.devDependencies }).filter(([name]) => name.startsWith('@orieljs/') || name === 'create-oriel-app')
      expect(ours.length, kit).toBeGreaterThan(0)
      for (const [name, spec] of ours) expect(`${kit} ${name} ${spec}`).toBe(`${kit} ${name} 1.2.3`)
    }
  })

  test('a "catalog:" name the root does not pin fails the composition', () => {
    const dir = layers({ 'a/package.json': JSON.stringify({ devDependencies: { 'left-pad': 'catalog:' } }) })
    expect(() => compose(dir, ['a'])).toThrow(ComposeError)
    expect(() => compose(dir, ['a'])).toThrow('"left-pad" is written "catalog:" but the monorepo root does not pin it.')
  })

  test('a workspace package written "catalog:" fails (it takes "{{version}}")', () => {
    const dir = layers({ 'a/package.json': JSON.stringify({ dependencies: { '@orieljs/vite': 'catalog:' } }) })
    expect(() => compose(dir, ['a'], { '@orieljs/vite': 'workspace:*' })).toThrow(/write "\{\{version\}\}"/)
  })

  test('the root _gitignore is concatenated without duplicates; nested ones are replaced', () => {
    const dir = layers({
      'a/package.json': '{}',
      'a/_gitignore': 'node_modules/\n.env\n',
      'a/storage/logs/_gitignore': '*\n!.gitignore\n',
      'b/_gitignore': '.env\n/public/build\n',
      'b/storage/logs/_gitignore': '*.log\n',
    })
    const tree = compose(dir, ['a', 'b'])
    expect(text(tree, '_gitignore')).toBe('node_modules/\n.env\n/public/build\n')
    expect(text(tree, 'storage/logs/_gitignore')).toBe('*.log\n')
    expect(mergeGitignore('a\n\n\nb\n', 'b\n\nc')).toBe('a\n\nb\n\nc\n')
  })

  test('layer.json removes earlier files and folders, and is never copied', () => {
    const dir = layers({
      'a/package.json': '{}',
      'a/routes/web.ts': 'web',
      'a/routes/console.ts': 'console',
      'a/resources/views/welcome.tsx': 'view',
      'a/resources/views/errors/404.tsx': 'view',
      'b/layer.json': JSON.stringify({ remove: ['routes/web.ts', 'resources/views'] }),
      'b/routes/api.ts': 'api',
    })
    const tree = compose(dir, ['a', 'b'])
    expect([...tree.keys()].sort()).toEqual(['package.json', 'routes/api.ts', 'routes/console.ts'])
  })

  test('removing a path no earlier layer has fails (a typo would silently keep the file)', () => {
    const dir = layers({ 'a/package.json': '{}', 'b/layer.json': JSON.stringify({ remove: ['routes/wb.ts'] }) })
    expect(() => compose(dir, ['a', 'b'])).toThrow('Layer "b" removes "routes/wb.ts", which no earlier layer has.')
  })

  test('an unknown layer and a missing package.json fail', () => {
    const dir = layers({ 'a/README.md': 'a' })
    expect(() => compose(dir, ['a', 'nope'])).toThrow(/Unknown layer "nope"/)
    expect(() => compose(dir, ['a'])).toThrow('No layer provides package.json.')
  })

  test('writeTree writes every file and keeps the executable bit', () => {
    const dir = layers({ 'a/package.json': '{}', 'a/oriel': '#!/usr/bin/env node\n', 'a/storage/logs/_gitignore': '*\n' })
    chmodSync(join(dir, 'a/oriel'), 0o755)
    const out = mkdtempSync(join(tmpdir(), 'oriel-out-'))
    dirs.push(out)
    writeTree(compose(dir, ['a']), out)
    expect(listFiles(out)).toEqual(['oriel', 'package.json', 'storage/logs/_gitignore'])
    expect(statSync(join(out, 'oriel')).mode & 0o111).not.toBe(0)
  })
})

describe('install-script allow-lists and the build', () => {
  test("layer.json allowBuilds add to the earlier layers' lists; a later layer wins on a name", () => {
    const dir = layers({
      'a/package.json': '{}',
      'a/layer.json': JSON.stringify({ allowBuilds: { esbuild: true, 'better-sqlite3': false } }),
      'b/layer.json': JSON.stringify({ remove: [] }),
      'c/layer.json': JSON.stringify({ allowBuilds: { lmdb: false, esbuild: false } }),
    })
    expect(kitAllowBuilds(dir, ['a', 'b'])).toEqual({ esbuild: true, 'better-sqlite3': false })
    expect(kitAllowBuilds(dir, ['a', 'b', 'c'])).toEqual({ esbuild: false, 'better-sqlite3': false, lmdb: false })
    expect(compose(dir, ['a', 'c']).has('layer.json')).toBe(false)
  })

  test("layer.json acceptPeers add to the earlier layers' map", () => {
    const dir = layers({
      'a/package.json': '{}',
      'a/layer.json': JSON.stringify({ acceptPeers: { '@angular/build': ['vitest'] } }),
      'b/layer.json': JSON.stringify({ acceptPeers: { '@angular/build': ['vitest', 'karma'], other: ['x'] } }),
      'c/layer.json': JSON.stringify({ remove: [] }),
    })
    expect(kitAcceptPeers(dir, ['a', 'c'])).toEqual({ '@angular/build': ['vitest'] })
    expect(kitAcceptPeers(dir, ['a', 'b'])).toEqual({ '@angular/build': ['vitest', 'karma'], other: ['x'] })
    expect(kitAcceptPeers(dir, ['c'])).toEqual({})
  })

  test('buildKits writes one folder per kit and kits.json, replacing an earlier build', () => {
    const dir = layers({
      'base/package.json': JSON.stringify({ name: 'app', devDependencies: { vite: 'catalog:' } }),
      'base/layer.json': JSON.stringify({ allowBuilds: { esbuild: true } }),
      'web/README.md': 'web',
      'api/layer.json': JSON.stringify({ remove: ['README.md'] }),
    })
    const out = join(dir, 'dist/kits')
    writeTree(new Map([['stale/file.txt', { contents: Buffer.from('old'), mode: 0o644 }]]), out)
    buildKits({ templates: dir, out, kits: { web: ['base', 'web'] }, catalog: { vite: '8.3.1' }, version: '1.2.3' })
    expect(listFiles(out)).toEqual(['kits.json', 'web/README.md', 'web/package.json'])
    expect(JSON.parse(readFileSync(join(out, 'kits.json'), 'utf8'))).toEqual({ web: { allowBuilds: { esbuild: true }, acceptPeers: {} } })
    expect(JSON.parse(readFileSync(join(out, 'web/package.json'), 'utf8')).devDependencies).toEqual({ vite: '8.3.1' })
  })
})

describe('the real templates', () => {
  test('every kit names layers that exist, starting with base', () => {
    for (const [kit, names] of Object.entries(KITS)) {
      expect(names[0], kit).toBe('base')
      for (const name of names) expect(statSync(join(templates, name)).isDirectory(), `${kit}: ${name}`).toBe(true)
    }
  })

  test('the base-only tree is templates/base with the versions filled in', () => {
    const tree = composeKit({ templates, layers: ['base'], catalog, version: '9.9.9' })
    const base = readTree(join(templates, 'base'))
    base.delete('layer.json')
    expect([...tree.keys()].sort()).toEqual([...base.keys()].sort())
    for (const [path, file] of base) if (path !== 'package.json') expect(tree.get(path)!.contents.equals(file.contents), path).toBe(true)
    const pkg = manifest(tree)
    expect(pkg.dependencies!['@orieljs/framework']).toBe('9.9.9')
    expect(pkg.devDependencies!['@orieljs/vite']).toBe('9.9.9')
    expect(pkg.devDependencies!.typescript).toBe(catalog.typescript)
    expect(JSON.stringify(pkg)).not.toContain('catalog:')
  })

  test('every kit composes with the root catalog', () => {
    for (const [kit, names] of Object.entries(KITS)) {
      expect(() => composeKit({ templates, layers: names, catalog, version: '9.9.9' }), kit).not.toThrow()
    }
  })

  test('every browser kit scrambles class names in its production builds; the API kit has no Vite', () => {
    for (const [kit, layers] of Object.entries(KITS)) {
      const config = text(composeKit({ templates, layers, catalog, version: '9.9.9' }), 'vite.config.ts')
      if (kit === 'api') expect(config, kit).toBeUndefined()
      else expect(config, kit).toMatch(/oriel\(\{[\s\S]*obfuscate: true[\s\S]*\}\)/)
    }
  })

  test('the skeleton fixes are in base', () => {
    const tree = composeKit({ templates, layers: ['base'], catalog, version: '9.9.9' })
    expect(text(tree, '_gitignore')).toContain('/public/build\n/public/hot\n/bootstrap/ssr\n/bootstrap/cache\n/resources/js/oriel/\n/types/routes.d.ts\n')
    expect([...tree.keys()].filter((p) => p.endsWith('.gitignore'))).toEqual([])
    expect([...tree.keys()].filter((p) => p.endsWith('_gitignore'))).toHaveLength(8)
    expect(tree.has('pnpm-lock.yaml')).toBe(false)
    expect(tree.has('.env')).toBe(false)
    expect(JSON.parse(text(tree, 'tsconfig.json')!).include).toContain('resources/views')
    expect(JSON.parse(text(tree, 'tsconfig.json')!).include).not.toContain('resources')
    expect(text(tree, 'config/http.ts')).not.toContain('redirect_users_to')
    expect(text(tree, 'tests/Feature/Boot.test.ts')).toContain("import providers from '../../bootstrap/providers'")
    expect(text(tree, 'config/logging.ts')).toContain("mail: { driver: 'single', path: join(basePath, 'storage/logs/mail.log'), level }")
    expect(text(tree, '.env.example')).toContain('# MAIL_LOG_CHANNEL=mail')
    // Laravel's line: the browser entries name the tab after the app (Vite expands ${APP_NAME} when it reads .env).
    expect(text(tree, '.env.example')).toMatch(/^VITE_APP_NAME="\$\{APP_NAME\}"$/m)
    expect(text(tree, 'vitest.config.ts')).toContain('plugins: [decorators()]')
  })
})

describe('two-factor in the browser kits', () => {
  const MIGRATION = 'database/migrations/0001_01_01_000003_add_two_factor_columns_to_users_table.ts'
  const kit = (layers: readonly string[]) => composeKit({ templates, layers: [...layers], catalog, version: '9.9.9' })

  test("the browser kits add two-factor; the API kit and the skeleton don't", () => {
    const kits: Array<[string, readonly string[]]> = [...Object.entries(KITS), ['skeleton', ['base']]]
    for (const [name, layers] of kits) {
      const tree = kit(layers)
      const browser = layers.includes('web')
      expect(tree.has(MIGRATION), name).toBe(browser)
      expect(text(tree, 'config/auth.ts')!.includes("two_factor: { enabled: true, methods: ['app'] }"), name).toBe(browser)
      expect(text(tree, 'app/Models/User.ts')!.includes('two_factor_secret'), name).toBe(browser)
      expect(text(tree, 'types/models.d.ts')!.includes('two_factor_secret'), name).toBe(browser)
    }
  })

  test("the Inertia kits' two-factor page fetches its setup and codes through lib/two-factor, the same file in all five", () => {
    const pages = { react: 'Settings/TwoFactor.tsx', vue: 'Settings/TwoFactor.vue', svelte: 'Settings/TwoFactor.svelte', solid: 'Settings/TwoFactor.tsx', angular: 'Settings/TwoFactor.component.ts' } as const
    const module = readFileSync(join(templates, 'inertia/resources/js/lib/two-factor.ts'), 'utf8')
    for (const [name, page] of Object.entries(pages)) {
      const tree = kit(KITS[name as keyof typeof pages])
      expect(text(tree, 'resources/js/lib/two-factor.ts'), name).toBe(module)
      const source = text(tree, `resources/js/pages/${page}`)!
      for (const used of ["from '@/lib/two-factor'", 'fetchSetup(', 'fetchRecoveryCodes(', 'whilePageShown(', 'settingUp', 'showRecoveryCodes']) {
        expect(source, `${name}: ${used}`).toContain(used)
      }
    }
    expect(kit(KITS.live).has('resources/js/lib/two-factor.ts')).toBe(false)
  })

  test("the kits' two-factor migration is what two-factor:install writes", () => {
    const tree = kit(KITS.react)
    expect(text(tree, MIGRATION)).toBe(TWO_FACTOR_COLUMNS_MIGRATION)
    const dir = mkdtempSync(join(tmpdir(), 'oriel-two-factor-'))
    dirs.push(dir)
    writeTree(tree, dir)
    expect(() => installTwoFactorMigration(join(dir, 'database/migrations'))).toThrow('The two-factor migration is there already')
  })

  test("the web layer's User and config/auth.ts are base's plus the two-factor lines", () => {
    const base = (path: string) => readFileSync(join(templates, 'base', path), 'utf8')
    const web = (path: string) => readFileSync(join(templates, 'web', path), 'utf8')
    expect(web('app/Models/User.ts')).toBe(
      base('app/Models/User.ts')
        .replace("hidden: string[] = ['password', 'remember_token']", "hidden: string[] = ['password', 'two_factor_secret', 'two_factor_recovery_codes', 'remember_token']")
        .replace("password: 'hashed' }", "password: 'hashed', two_factor_confirmed_at: 'datetime' }"),
    )
    expect(web('config/auth.ts')).toBe(base('config/auth.ts').replace('  password_timeout: 10800,\n', "  password_timeout: 10800,\n  two_factor: { enabled: true, methods: ['app'] },\n"))
  })
})
