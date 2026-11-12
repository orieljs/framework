import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { localPackages, prepareManifest } from '../../src/Oriel/CreateApp/manifest'
import { detectPackageManager, needsShell, runCommand, runtimeFor, versionAtLeast } from '../../src/Oriel/CreateApp/packageManager'

const template = {
  name: 'oriel-app',
  private: true,
  type: 'module',
  scripts: { start: 'node oriel serve', typecheck: 'node oriel route:types && tsc --noEmit', test: 'vitest run' },
  packageManager: 'pnpm@10.34.5+sha512.abc',
  dependencies: { '@orieljs/framework': '^0.1.0', tsx: '4.23.15' },
  devDependencies: { '@orieljs/vite': '^0.1.0', vite: '8.3.1' },
}
const allowBuilds = { esbuild: true, 'better-sqlite3': false, '@parcel/watcher': false }

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

function packs(): string {
  const dir = mkdtempSync(join(tmpdir(), 'oriel-packs-'))
  dirs.push(dir)
  for (const file of ['orieljs-framework-0.1.0-alpha.4.tgz', 'orieljs-vite-0.1.0-alpha.4.tgz', 'orieljs-inertia-client-0.1.0-alpha.4.tgz', 'create-oriel-app-0.1.0-alpha.4.tgz', 'notes.txt']) {
    writeFileSync(join(dir, file), '')
  }
  return dir
}

describe('package manager detection', () => {
  test.each([
    ['pnpm/10.34.5 npm/? node/v24.19.0 darwin arm64', { name: 'pnpm', version: '10.34.5' }],
    ['npm/11.17.0 node/v24.19.0 darwin arm64 workspaces/false', { name: 'npm', version: '11.17.0' }],
    ['yarn/1.22.22 npm/? node/v24.19.0 darwin arm64', { name: 'yarn', version: '1.22.22' }],
    ['bun/1.4.2 npm/? node/v24.3.0 darwin arm64', { name: 'bun', version: '1.4.2' }],
  ])('%s', (agent, expected) => {
    expect(detectPackageManager(agent)).toEqual(expected)
  })

  test('an unknown or missing user agent detects nothing', () => {
    expect(detectPackageManager(undefined)).toBeUndefined()
    expect(detectPackageManager('')).toBeUndefined()
    expect(detectPackageManager('cnpm/9.0.0 node/v24')).toBeUndefined()
  })

  test('commands per package manager', () => {
    expect(runtimeFor('bun')).toBe('bun')
    expect(runtimeFor('pnpm')).toBe('node')
    expect(runCommand('npm', 'dev')).toBe('npm run dev')
    expect(runCommand('pnpm', 'dev')).toBe('pnpm dev')
    expect(runCommand('yarn', 'dev')).toBe('yarn dev')
    expect(runCommand('bun', 'build')).toBe('bun run build')
    expect(versionAtLeast('10.26.0', '10.26.0')).toBe(true)
    expect(versionAtLeast('12.9.1', '10.26.0')).toBe(true)
    expect(versionAtLeast('10.25.9', '10.26.0')).toBe(false)
    expect(versionAtLeast('9.15.9', '10.26.0')).toBe(false)
    expect(versionAtLeast('11.0.0-rc.1', '10.26.0')).toBe(true)
  })
})

describe('prepareManifest', () => {
  test('pnpm: packageManager with the version in use, allowBuilds in pnpm-workspace.yaml, no pnpm field', () => {
    const { manifest, files } = prepareManifest(template, { name: 'blog', pm: { name: 'pnpm', version: '12.9.1' }, allowBuilds })
    expect(manifest.name).toBe('blog')
    expect(manifest.packageManager).toBe('pnpm@12.9.1')
    expect(manifest.pnpm).toBeUndefined()
    expect(files).toEqual({ 'pnpm-workspace.yaml': 'allowBuilds:\n  esbuild: true\n  better-sqlite3: false\n  "@parcel/watcher": false\n' })
    expect(Object.keys(manifest)[0]).toBe('name')
  })

  test('pnpm before 10.26 reads the pnpm field of package.json instead', () => {
    const { manifest, files } = prepareManifest(template, { name: 'blog', pm: { name: 'pnpm', version: '9.15.9' }, allowBuilds })
    expect(files).toEqual({})
    expect(manifest.pnpm).toEqual({ onlyBuiltDependencies: ['esbuild'], ignoredBuiltDependencies: ['better-sqlite3', '@parcel/watcher'] })
  })

  test('pnpm with an unknown version: no packageManager, the current format', () => {
    const { manifest, files } = prepareManifest(template, { name: 'blog', pm: { name: 'pnpm' }, allowBuilds })
    expect(manifest.packageManager).toBeUndefined()
    expect(Object.keys(files)).toEqual(['pnpm-workspace.yaml'])
  })

  test('npm: no packageManager, the allow-list as allowScripts', () => {
    const { manifest, files } = prepareManifest(template, { name: 'blog', pm: { name: 'npm', version: '11.17.0' }, allowBuilds })
    expect(manifest.packageManager).toBeUndefined()
    expect(manifest.allowScripts).toEqual(allowBuilds)
    expect(files).toEqual({})
  })

  test('bun: no packageManager, no allow-list, and the scripts run bun oriel', () => {
    const { manifest, files } = prepareManifest(template, { name: 'blog', pm: { name: 'bun', version: '1.4.2' }, allowBuilds })
    expect(manifest.packageManager).toBeUndefined()
    expect(manifest.allowScripts).toBeUndefined()
    expect(manifest.scripts).toEqual({ start: 'bun oriel serve', typecheck: 'bun oriel route:types && tsc --noEmit', test: 'bun --bun vitest run' })
    expect(files).toEqual({})
  })

  const withSqlite = { ...template, dependencies: { ...template.dependencies, 'better-sqlite3': '13.0.3' } }

  test.each(['npm', 'pnpm', 'yarn'] as const)('a Node app gets better-sqlite3: %s', (name) => {
    const { manifest } = prepareManifest(withSqlite, { name: 'blog', pm: { name, version: '10.34.5' }, allowBuilds })

    expect(manifest.dependencies).toHaveProperty(['better-sqlite3'], '13.0.3')
  })

  test('a Bun app gets no better-sqlite3', () => {
    const { manifest } = prepareManifest(withSqlite, { name: 'blog', pm: { name: 'bun', version: '1.4.2' }, allowBuilds })

    expect(manifest.dependencies).not.toHaveProperty(['better-sqlite3'])
    expect(manifest.dependencies).toHaveProperty(['@orieljs/framework'])
  })

  test('yarn: classic gets nothing extra; Yarn 2+ gets the node_modules linker and packageManager, so corepack picks that Yarn', () => {
    const classic = prepareManifest(template, { name: 'blog', pm: { name: 'yarn', version: '1.22.22' }, allowBuilds })
    expect(classic.files).toEqual({})
    expect(classic.manifest.packageManager).toBeUndefined()
    const berry = prepareManifest(template, { name: 'blog', pm: { name: 'yarn', version: '4.9.2' }, allowBuilds })
    expect(berry.files).toEqual({ '.yarnrc.yml': 'nodeLinker: node-modules\n' })
    expect(berry.manifest.packageManager).toBe('yarn@4.9.2')
  })

  test('yarn of an unknown version gets the linker too: Yarn 2+ needs it, and classic Yarn never reads .yarnrc.yml', () => {
    const { manifest, files } = prepareManifest(template, { name: 'blog', pm: { name: 'yarn' }, allowBuilds })
    expect(files).toEqual({ '.yarnrc.yml': 'nodeLinker: node-modules\n' })
    expect(manifest.packageManager).toBeUndefined()
  })

  test('pnpm-workspace.yaml quotes keys that YAML would read as another type', () => {
    const { files } = prepareManifest(template, { name: 'blog', pm: { name: 'pnpm' }, allowBuilds: { true: true, null: false, yes: true, esbuild: true } })
    expect(files['pnpm-workspace.yaml']).toBe('allowBuilds:\n  "true": true\n  "null": false\n  "yes": true\n  esbuild: true\n')
  })

  describe('acceptPeers: a peer dependency takes the app\'s own version (@angular/build 21 asks for vitest 4)', () => {
    const angular = { ...template, devDependencies: { ...template.devDependencies, '@angular/build': '21.2.26', vitest: '5.0.1' } }
    const acceptPeers = { '@angular/build': ['vitest'], 'some-plugin': ['not-a-dependency'] }

    test("pnpm: peerDependencyRules.allowedVersions with the app's version, in pnpm-workspace.yaml or the pnpm field", () => {
      expect(prepareManifest(angular, { name: 'blog', pm: { name: 'pnpm', version: '10.34.5' }, allowBuilds: {}, acceptPeers }).files).toEqual({
        'pnpm-workspace.yaml': 'peerDependencyRules:\n  allowedVersions:\n    "@angular/build>vitest": "5.0.1"\n',
      })
      expect(prepareManifest(angular, { name: 'blog', pm: { name: 'pnpm', version: '9.15.9' }, allowBuilds: {}, acceptPeers }).manifest.pnpm).toEqual({
        peerDependencyRules: { allowedVersions: { '@angular/build>vitest': '5.0.1' } },
      })
    })

    test("npm: an override that points the peer at the app's own dependency, next to the tarballs", () => {
      expect(prepareManifest(angular, { name: 'blog', pm: { name: 'npm' }, allowBuilds: {}, acceptPeers }).manifest.overrides).toEqual({
        '@angular/build': { vitest: '$vitest' },
      })
      const dir = packs()
      const { manifest } = prepareManifest(angular, { name: 'blog', pm: { name: 'npm' }, allowBuilds: {}, acceptPeers, packagesDir: dir })
      expect(manifest.overrides).toMatchObject({ '@angular/build': { vitest: '$vitest' }, '@orieljs/framework': `file:${join(dir, 'orieljs-framework-0.1.0-alpha.4.tgz')}` })
    })

    test('npm: every accepted peer of one package lands in its override', () => {
      const app = { ...angular, devDependencies: { ...angular.devDependencies, karma: '6.4.4' } }
      const { manifest } = prepareManifest(app, { name: 'blog', pm: { name: 'npm' }, allowBuilds: {}, acceptPeers: { '@angular/build': ['vitest', 'karma'] } })
      expect(manifest.overrides).toEqual({ '@angular/build': { vitest: '$vitest', karma: '$karma' } })
    })

    test('bun and yarn need nothing; a kit without the setting gets nothing', () => {
      for (const name of ['bun', 'yarn'] as const) {
        const { manifest, files } = prepareManifest(angular, { name: 'blog', pm: { name, version: name === 'bun' ? '1.4.2' : '1.22.22' }, allowBuilds: {}, acceptPeers })
        expect([manifest.overrides, manifest.resolutions, files]).toEqual([undefined, undefined, {}])
      }
      expect(prepareManifest(template, { name: 'blog', pm: { name: 'npm' }, allowBuilds: {}, acceptPeers }).manifest.overrides).toBeUndefined()
    })
  })

  test('the template is not modified', () => {
    const copy = structuredClone(template)
    prepareManifest(template, { name: 'blog', pm: { name: 'bun' }, allowBuilds })
    expect(template).toEqual(copy)
  })
})

describe('ORIEL_PACKAGES_DIR (the kit matrix)', () => {
  test('localPackages maps every @orieljs tarball by package name', () => {
    const dir = packs()
    expect(localPackages(dir)).toEqual({
      '@orieljs/framework': `file:${join(dir, 'orieljs-framework-0.1.0-alpha.4.tgz')}`,
      '@orieljs/inertia-client': `file:${join(dir, 'orieljs-inertia-client-0.1.0-alpha.4.tgz')}`,
      '@orieljs/vite': `file:${join(dir, 'orieljs-vite-0.1.0-alpha.4.tgz')}`,
    })
  })

  test('a missing folder or one without tarballs fails', () => {
    expect(() => localPackages('/nonexistent/packs')).toThrow('ORIEL_PACKAGES_DIR: /nonexistent/packs does not exist.')
    const empty = mkdtempSync(join(tmpdir(), 'oriel-packs-'))
    dirs.push(empty)
    expect(() => localPackages(empty)).toThrow(/no @orieljs tarballs/)
  })

  test.each([
    ['npm', '11.17.0', 'overrides'],
    ['bun', '1.4.2', 'overrides'],
    ['yarn', '1.22.22', 'resolutions'],
  ] as const)('%s: direct dependencies and the %s key use the same file: specs', (name, version, key) => {
    const dir = packs()
    const { manifest } = prepareManifest(template, { name: 'blog', pm: { name, version }, allowBuilds, packagesDir: dir })
    const framework = `file:${join(dir, 'orieljs-framework-0.1.0-alpha.4.tgz')}`
    expect(manifest.dependencies!['@orieljs/framework']).toBe(framework)
    expect(manifest.devDependencies!['@orieljs/vite']).toBe(`file:${join(dir, 'orieljs-vite-0.1.0-alpha.4.tgz')}`)
    expect(manifest.dependencies!.tsx).toBe('4.23.15')
    expect((manifest[key] as Record<string, string>)['@orieljs/framework']).toBe(framework)
    expect((manifest[key] as Record<string, string>)['@orieljs/inertia-client']).toMatch(/^file:/)
  })

  test('pnpm: the overrides go into pnpm-workspace.yaml (pnpm 11+ ignores the pnpm field)', () => {
    const dir = packs()
    const { manifest, files } = prepareManifest(template, { name: 'blog', pm: { name: 'pnpm', version: '10.34.5' }, allowBuilds, packagesDir: dir })
    expect(manifest.pnpm).toBeUndefined()
    expect(files['pnpm-workspace.yaml']).toContain(`overrides:\n  "@orieljs/framework": ${JSON.stringify(`file:${join(dir, 'orieljs-framework-0.1.0-alpha.4.tgz')}`)}\n`)
    expect(manifest.dependencies!['@orieljs/framework']).toMatch(/^file:/)
  })
})

describe('needsShell', () => {
  test('only npm, pnpm and yarn need a shell, and only on Windows', () => {
    for (const command of ['npm', 'pnpm', 'yarn']) {
      expect(needsShell(command, 'win32')).toBe(true)
      expect(needsShell(command, 'darwin')).toBe(false)
    }
    for (const command of ['git', 'node', 'bun']) {
      expect(needsShell(command, 'win32')).toBe(false)
      expect(needsShell(command, 'darwin')).toBe(false)
    }
  })
})
