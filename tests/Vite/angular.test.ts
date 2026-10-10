import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { oriel, type OrielPluginOptions } from '@orieljs/vite'
import { build, type Plugin } from 'vite'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

// Every test runs a Vite build with the Angular compiler: allow for a loaded machine (the default 5 s fails at load 30+).
vi.setConfig({ testTimeout: 30_000 })

// Inside tests/ (gitignored .tmp-app-*), so the app resolves @angular/compiler-cli like an installed app does.
let root: string

const TSCONFIG = {
  compilerOptions: {
    target: 'ES2022',
    module: 'ESNext',
    moduleResolution: 'bundler',
    lib: ['ES2023', 'DOM'],
    types: [],
    strict: true,
    experimentalDecorators: true,
    useDefineForClassFields: false,
    skipLibCheck: true,
    isolatedModules: true,
  },
  include: ['./**/*.ts', '../../lib/**/*.d.ts'],
}

beforeEach(() => {
  root = mkdtempSync(join(import.meta.dirname, '.tmp-app-angular-'))
  mkdirSync(join(root, 'resources', 'js'), { recursive: true })
  // A partially compiled library component (ngc compilationMode "partial"), as @orieljs/inertia-angular ships.
  cpSync(join(import.meta.dirname, 'fixtures', 'angular'), join(root, 'lib'), { recursive: true })
  writeFileSync(join(root, 'resources', 'js', 'tsconfig.json'), JSON.stringify(TSCONFIG, null, 2))
  writeFileSync(
    join(root, 'resources', 'js', 'app.ts'),
    [
      "import { Component } from '@angular/core'",
      "import { Greeting } from '../../lib/greeting.js'",
      '',
      "@Component({ selector: 'oriel-app', imports: [Greeting], template: '<oriel-greeting name=\"kit\" />' })",
      'export class App {}',
      '',
    ].join('\n'),
  )
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

/** `vite build` of the app through oriel({ framework: 'angular' }), Angular left external; returns the entry chunk. */
async function buildApp(options: Partial<OrielPluginOptions> = {}, without?: string): Promise<string> {
  await build({
    root,
    configFile: false,
    logLevel: 'silent',
    mode: 'production',
    build: { minify: false, rolldownOptions: { external: [/^@angular\//, /^rxjs/, 'tslib'] } },
    plugins: (oriel({ framework: 'angular', input: 'resources/js/app.ts', types: false, refresh: false, ...options }) as Plugin[]).filter((plugin) => plugin?.name !== without),
  })
  const assets = join(root, 'public', 'build', 'assets')
  return readFileSync(join(assets, readdirSync(assets).find((file) => file.startsWith('app-'))!), 'utf8')
}

test('a production build links partially compiled libraries', async () => {
  const js = await buildApp()
  // The library component, linked: full definitions, no declarations left for a JIT compiler.
  expect(js).not.toContain('ɵɵngDeclare')
  expect(js).toMatch(/selectors: \[\["oriel-greeting"\]\]/)
})

test('without the linker the library keeps its declarations (what failed in the browser)', async () => {
  expect(await buildApp({}, 'oriel:angular-linker')).toContain('ɵɵngDeclareComponent')
})

test('the linker is a build-only plugin of the angular framework', () => {
  const names = (framework?: OrielPluginOptions['framework']) => (oriel({ input: 'a.ts', framework, types: false, refresh: false }) as Plugin[]).map((plugin) => plugin?.name)
  const linker = (oriel({ input: 'a.ts', framework: 'angular', types: false, refresh: false }) as Plugin[]).find((plugin) => plugin?.name === 'oriel:angular-linker')
  expect(linker?.apply).toBe('build')
  expect(names('react')).not.toContain('oriel:angular-linker')
  expect(names()).not.toContain('oriel:angular-linker')
})

test('a tsconfig with noEmit fails the build instead of emitting an empty app', async () => {
  writeFileSync(join(root, 'resources', 'js', 'tsconfig.json'), JSON.stringify({ ...TSCONFIG, compilerOptions: { ...TSCONFIG.compilerOptions, noEmit: true } }))
  await expect(buildApp()).rejects.toThrow('resources/js/tsconfig.json sets "noEmit"')
})

test('Analog compiles with resources/js/tsconfig.json unless frameworkOptions names another', async () => {
  const analog = createRequire(join(import.meta.dirname, '../../src/Oriel/Vite/package.json')).resolve('@analogjs/vite-plugin-angular')
  const seen: unknown[] = []
  vi.resetModules()
  vi.doMock(analog, () => ({ default: (options: unknown) => (seen.push(options), []) }))
  try {
    const vite = await import('@orieljs/vite')
    await Promise.all(vite.oriel({ input: 'a.ts', framework: 'angular', types: false, refresh: false }))
    await Promise.all(vite.oriel({ input: 'a.ts', framework: 'angular', frameworkOptions: { tsconfig: 'tsconfig.app.json', jit: false }, types: false, refresh: false }))
  } finally {
    vi.doUnmock(analog)
    vi.resetModules()
  }
  expect(seen).toEqual([{ tsconfig: 'resources/js/tsconfig.json' }, { tsconfig: 'tsconfig.app.json', jit: false }])
})

test('frameworkOptions.tsconfig is the one checked for noEmit', async () => {
  writeFileSync(join(root, 'resources', 'js', 'tsconfig.app.json'), JSON.stringify({ ...TSCONFIG, compilerOptions: { ...TSCONFIG.compilerOptions, noEmit: true } }))
  await expect(buildApp({ frameworkOptions: { tsconfig: 'resources/js/tsconfig.app.json' } })).rejects.toThrow('resources/js/tsconfig.app.json sets "noEmit"')
})
