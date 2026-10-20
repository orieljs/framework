import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HttpRequest } from '@orieljs/contracts'
import { Application, Vite, vite, ViteError, viteReactRefresh } from '@orieljs/foundation'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

/** A real Vite 8 manifest: app.js imports shared.js (with CSS), app.css and logo.svg, and lazily lazy.js. */
const MANIFEST = {
  '_shared-BMQDDqow.js': { file: 'assets/shared-BMQDDqow.js', name: 'shared', css: ['assets/shared-DGHcJQv2.css'] },
  '_shared-DGHcJQv2.css': { file: 'assets/shared-DGHcJQv2.css', src: '_shared-DGHcJQv2.css' },
  'resources/css/app.css': { file: 'assets/app-W1erjkBN.css', name: 'app', names: ['app.css'], src: 'resources/css/app.css', isEntry: true },
  'resources/img/logo.svg': { file: 'assets/logo-DI8b0nTG.svg', src: 'resources/img/logo.svg' },
  'resources/js/app.js': {
    file: 'assets/app-CbmxeYtW.js',
    name: 'app',
    src: 'resources/js/app.js',
    isEntry: true,
    imports: ['_shared-BMQDDqow.js'],
    dynamicImports: ['resources/js/lazy.js'],
    css: ['assets/app-W1erjkBN.css'],
    assets: ['assets/logo-DI8b0nTG.svg'],
  },
  'resources/js/lazy.js': { file: 'assets/lazy-D-NeuTwi.js', name: 'lazy', src: 'resources/js/lazy.js', isDynamicEntry: true, imports: ['_shared-BMQDDqow.js'] },
  'resources/js/other.js': { file: 'assets/other-NzutaY-Q.js', name: 'other', src: 'resources/js/other.js', isEntry: true, imports: ['_shared-BMQDDqow.js'] },
}

let base: string
let app: Application

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'oriel-vite-'))
  mkdirSync(join(base, 'public', 'build'), { recursive: true })
  writeFileSync(join(base, 'public', 'build', 'manifest.json'), JSON.stringify(MANIFEST))
  app = new Application(base)
})

afterEach(() => rmSync(base, { recursive: true, force: true }))

const make = () => new Vite(app).createAssetPathsUsing((path) => `https://app.test/${path}`)

describe('build mode (manifest)', () => {
  test('renders preloads (styles first), then stylesheets, then scripts, like Laravel', () => {
    expect(make().tags(['resources/js/app.js', 'resources/js/other.js']).toHtml()).toBe(
      '<link rel="preload" as="style" href="https://app.test/build/assets/shared-DGHcJQv2.css" />' +
        '<link rel="preload" as="style" href="https://app.test/build/assets/app-W1erjkBN.css" />' +
        '<link rel="modulepreload" as="script" href="https://app.test/build/assets/app-CbmxeYtW.js" />' +
        '<link rel="modulepreload" as="script" href="https://app.test/build/assets/shared-BMQDDqow.js" />' +
        '<link rel="modulepreload" as="script" href="https://app.test/build/assets/other-NzutaY-Q.js" />' +
        '<link rel="stylesheet" href="https://app.test/build/assets/shared-DGHcJQv2.css" data-navigate-track />' +
        '<link rel="stylesheet" href="https://app.test/build/assets/app-W1erjkBN.css" data-navigate-track />' +
        '<script type="module" src="https://app.test/build/assets/app-CbmxeYtW.js" data-navigate-track></script>' +
        '<script type="module" src="https://app.test/build/assets/other-NzutaY-Q.js" data-navigate-track></script>',
    )
  })

  test('a CSS entry point is a stylesheet', () => {
    expect(make().tags('resources/css/app.css').toHtml()).toBe(
      '<link rel="preload" as="style" href="https://app.test/build/assets/app-W1erjkBN.css" />' +
        '<link rel="stylesheet" href="https://app.test/build/assets/app-W1erjkBN.css" data-navigate-track />',
    )
  })

  test('nonce, integrity and custom attributes reach every tag; a preload resolver may drop a preload', () => {
    const manifest = structuredClone(MANIFEST) as Record<string, Record<string, unknown>>
    manifest['resources/js/other.js']!.integrity = 'sha384-abc'
    writeFileSync(join(base, 'public', 'build', 'manifest.json'), JSON.stringify(manifest))
    utimesSync(join(base, 'public', 'build', 'manifest.json'), new Date(), new Date(Date.now() + 5000))
    const instance = make()
    instance.useCspNonce('n1')
    instance.useScriptTagAttributes({ defer: true, crossorigin: 'anonymous' })
    instance.usePreloadTagAttributes((_src, url) => (url.endsWith('shared-DGHcJQv2.css') ? false : {}))
    const html = instance.tags('resources/js/other.js').toHtml()
    expect(html).toBe(
      '<link rel="modulepreload" as="script" href="https://app.test/build/assets/other-NzutaY-Q.js" nonce="n1" crossorigin="anonymous" integrity="sha384-abc" />' +
        '<link rel="modulepreload" as="script" href="https://app.test/build/assets/shared-BMQDDqow.js" nonce="n1" crossorigin="anonymous" />' +
        '<link rel="stylesheet" href="https://app.test/build/assets/shared-DGHcJQv2.css" nonce="n1" data-navigate-track />' +
        '<script type="module" src="https://app.test/build/assets/other-NzutaY-Q.js" nonce="n1" data-navigate-track integrity="sha384-abc" defer crossorigin="anonymous"></script>',
    )
    expect(Object.keys(instance.preloadedAssets())).toEqual(['https://app.test/build/assets/other-NzutaY-Q.js', 'https://app.test/build/assets/shared-BMQDDqow.js'])
  })

  test('asset(), content() and manifestHash()', () => {
    expect(make().asset('resources/img/logo.svg')).toBe('https://app.test/build/assets/logo-DI8b0nTG.svg')
    mkdirSync(join(base, 'public', 'build', 'assets'), { recursive: true })
    writeFileSync(join(base, 'public', 'build', 'assets', 'logo-DI8b0nTG.svg'), '<svg/>')
    expect(make().content('resources/img/logo.svg')).toBe('<svg/>')
    expect(make().manifestHash()).toMatch(/^[0-9a-f]{32}$/)
  })

  test('a missing entry or manifest is a ViteError', () => {
    expect(() => make().tags('resources/js/missing.js')).toThrow('Unable to locate file in Vite manifest: resources/js/missing.js.')
    rmSync(join(base, 'public', 'build', 'manifest.json'))
    expect(() => make().tags('resources/js/app.js')).toThrow(ViteError)
    expect(make().manifestHash()).toBeUndefined()
  })

  test('without a URL generator, asset paths use app.asset_url or the site root', () => {
    expect(new Vite(app).asset('resources/img/logo.svg')).toBe('/build/assets/logo-DI8b0nTG.svg')
  })
})

describe('hot mode (dev server)', () => {
  beforeEach(() => writeFileSync(join(base, 'public', 'hot'), 'http://[::1]:5173'))

  test('points every entry at the dev server, after @vite/client', () => {
    expect(make().tags(['resources/js/app.js', 'resources/css/app.css']).toHtml()).toBe(
      '<script type="module" src="http://[::1]:5173/@vite/client" data-navigate-track></script>' +
        '<script type="module" src="http://[::1]:5173/resources/js/app.js" data-navigate-track></script>' +
        '<link rel="stylesheet" href="http://[::1]:5173/resources/css/app.css" data-navigate-track />',
    )
    expect(make().asset('resources/img/logo.svg')).toBe('http://[::1]:5173/resources/img/logo.svg')
    expect(make().manifestHash()).toBeUndefined()
  })

  test('renders the React Refresh preamble', () => {
    const instance = make()
    instance.useCspNonce('n1')
    expect(instance.reactRefresh()?.toHtml()).toBe(
      [
        '<script type="module" nonce="n1">',
        "    import RefreshRuntime from 'http://[::1]:5173/@react-refresh'",
        '    RefreshRuntime.injectIntoGlobalHook(window)',
        '    window.$RefreshReg$ = () => {}',
        '    window.$RefreshSig$ = () => (type) => type',
        '    window.__vite_plugin_react_preamble_installed__ = true',
        '</script>',
      ].join('\n'),
    )
  })
})

describe('helpers', () => {
  test('vite() and viteReactRefresh() use a per-request instance', async () => {
    const scope = app.createScope()
    scope.instance(HttpRequest, {} as HttpRequest)
    await scope.run(async () => {
      vite().useCspNonce('request-nonce')
      expect(vite().cspNonce()).toBe('request-nonce')
      expect(vite('resources/css/app.css').toHtml()).toContain('nonce="request-nonce"')
      expect(viteReactRefresh()).toBeUndefined()
    })
    const other = app.createScope()
    other.instance(HttpRequest, {} as HttpRequest)
    await other.run(async () => expect(vite().cspNonce()).toBeUndefined())
    expect(other.make(Vite)).not.toBe(scope.make(Vite))
  })

  test('two overlapping requests keep their own CSP nonce', async () => {
    let bothSet!: () => void
    const ready = new Promise<void>((resolve) => (bothSet = resolve))
    let set = 0
    const request = async (nonce: string) => {
      const scope = app.createScope()
      scope.instance(HttpRequest, {} as HttpRequest)
      return scope.run(async () => {
        vite().useCspNonce(nonce)
        if (++set === 2) bothSet()
        await ready
        return vite().cspNonce()
      })
    }
    expect(await Promise.all([request('first'), request('second')])).toEqual(['first', 'second'])
  })
})
