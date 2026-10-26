import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Application, Vite } from '@orieljs/foundation'
import { frameworkPlugin, oriel, PLACEHOLDER_ORIGIN, refreshPlugin, typesPlugin } from '@orieljs/vite'
import { build, createServer, type Plugin, type UserConfig, type ViteDevServer } from 'vite'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'oriel-vite-plugin-'))
  mkdirSync(join(root, 'resources', 'js'), { recursive: true })
  mkdirSync(join(root, 'resources', 'css'), { recursive: true })
  mkdirSync(join(root, 'resources', 'img'), { recursive: true })
  writeFileSync(join(root, 'resources', 'img', 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>')
  writeFileSync(join(root, 'resources', 'css', 'app.css'), 'body { color: red }')
  writeFileSync(join(root, 'resources', 'js', 'app.js'), "import '../css/app.css'\nimport logo from '../img/logo.svg'\nexport default logo\n")
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

/** The config the core plugin returns for a command. */
function configFor(command: 'build' | 'serve', user: UserConfig = {}): UserConfig {
  const core = (oriel({ input: 'resources/js/app.js', types: false }) as Plugin[])[0]!
  const hook = core.config as (config: UserConfig, env: { command: string; mode: string }) => UserConfig
  return hook({ root, envDir: root, ...user }, { command, mode: 'production' })
}

describe('config', () => {
  test('build: assets under public/build with a manifest.json, nothing inlined', () => {
    const config = configFor('build')
    expect(config.base).toBe('/build/')
    expect(config.publicDir).toBe(false)
    expect(config.build).toMatchObject({ manifest: 'manifest.json', ssrManifest: false, outDir: 'public/build', assetsInlineLimit: 0, rolldownOptions: { input: 'resources/js/app.js' } })
  })

  test("build: @inertiajs/vite's SOURCEMAP_BROKEN warning is dropped; every other log reaches Vite, or the app's onLog", () => {
    type OnLog = (level: string, log: { code?: string; plugin?: string; message: string }, handler: (level: string, log: { code?: string }) => void) => void
    const seen: string[] = []
    const handler = (level: string, log: { code?: string }) => void seen.push(`${level} ${log.code}`)
    const onLog = configFor('build').build!.rolldownOptions!.onLog as unknown as OnLog
    onLog('warn', { code: 'SOURCEMAP_BROKEN', plugin: '@inertiajs/vite', message: 'Sourcemap is likely to be incorrect' }, handler)
    onLog('warn', { code: 'SOURCEMAP_BROKEN', plugin: 'my-plugin', message: 'Sourcemap is likely to be incorrect' }, handler)
    onLog('warn', { code: 'CIRCULAR_DEPENDENCY', message: 'a -> b -> a' }, handler)
    expect(seen).toEqual(['warn SOURCEMAP_BROKEN', 'warn CIRCULAR_DEPENDENCY'])

    const own: string[] = []
    const app = (level: string, log: { code?: string }) => void own.push(`${level} ${log.code}`)
    const withApp = configFor('build', { build: { rolldownOptions: { onLog: app as never } } }).build!.rolldownOptions!.onLog as unknown as OnLog
    withApp('warn', { code: 'SOURCEMAP_BROKEN', plugin: '@inertiajs/vite', message: '' }, handler)
    withApp('info', { code: 'PLUGIN_TIMINGS', message: '' }, handler)
    expect(own).toEqual(['info PLUGIN_TIMINGS'])
  })

  test("build: the app's onLog under the older build.rollupOptions also gets every log but the dropped one", () => {
    type OnLog = (level: string, log: { code?: string; plugin?: string; message: string }, handler: (level: string, log: { code?: string }) => void) => void
    const own: string[] = []
    const app = (level: string, log: { code?: string }) => void own.push(`${level} ${log.code}`)
    const onLog = configFor('build', { build: { rollupOptions: { onLog: app as never } } }).build!.rolldownOptions!.onLog as unknown as OnLog
    onLog('warn', { code: 'SOURCEMAP_BROKEN', plugin: '@inertiajs/vite', message: '' }, () => undefined)
    onLog('warn', { code: 'CIRCULAR_DEPENDENCY', message: 'a -> b -> a' }, () => undefined)
    expect(own).toEqual(['warn CIRCULAR_DEPENDENCY'])
  })

  test('serve: an empty base and the placeholder origin, with CORS for the app', () => {
    writeFileSync(join(root, '.env'), 'APP_URL=http://blog.test')
    const config = configFor('serve')
    expect(config.base).toBe('')
    expect(config.server?.origin).toBe(PLACEHOLDER_ORIGIN)
    expect((config.server?.cors as { origin: unknown[] }).origin).toContain('http://blog.test')
  })

  test('ASSET_URL prefixes the build base', () => {
    writeFileSync(join(root, '.env'), 'ASSET_URL=https://cdn.example.com/')
    expect(configFor('build').base).toBe('https://cdn.example.com/build/')
  })

  test('an SSR build goes to bootstrap/ssr with an SSR manifest', () => {
    const core = (oriel({ input: 'resources/js/app.js', ssr: 'resources/js/ssr.js', types: false }) as Plugin[])[0]!
    const config = (core.config as (config: UserConfig, env: { command: string; mode: string }) => UserConfig)({ root, envDir: root, build: { ssr: true } }, { command: 'build', mode: 'production' })
    expect(config.build).toMatchObject({ manifest: false, ssrManifest: 'ssr-manifest.json', outDir: 'bootstrap/ssr', rolldownOptions: { input: 'resources/js/ssr.js' } })
  })

  test('the user config wins', () => {
    const config = configFor('build', { base: '/assets/', build: { outDir: 'dist', manifest: true } })
    expect(config.base).toBe('/assets/')
    expect(config.build).toMatchObject({ outDir: 'dist', manifest: true })
  })

  test('input is required', () => {
    expect(() => oriel({ input: [] })).toThrow('missing configuration for "input"')
  })
})

describe('vite build', () => {
  test('writes public/build/manifest.json that Oriel renders tags from', async () => {
    await build({ root, configFile: false, logLevel: 'silent', plugins: [oriel({ input: ['resources/js/app.js'], types: false, refresh: false })] })
    const manifest = JSON.parse(readFileSync(join(root, 'public', 'build', 'manifest.json'), 'utf8')) as Record<string, { file: string; css?: string[]; isEntry?: boolean }>
    const entry = manifest['resources/js/app.js']!
    expect(entry.isEntry).toBe(true)
    expect(entry.css).toHaveLength(1)
    const tags = new Vite(new Application(root)).tags('resources/js/app.js').toHtml()
    expect(tags).toContain(`<script type="module" src="/build/${entry.file}" data-navigate-track></script>`)
    expect(tags).toContain(`<link rel="stylesheet" href="/build/${entry.css![0]}" data-navigate-track />`)
  }, 60_000)
})

describe('dev server', () => {
  let server: ViteDevServer | undefined
  let vitest: string | undefined

  beforeEach(() => {
    // The hot file is skipped under Vitest (like laravel-vite-plugin); this suite exercises it.
    vitest = process.env.VITEST
    delete process.env.VITEST
  })

  afterEach(async () => {
    process.env.VITEST = vitest
    await server?.close()
    server = undefined
  })

  async function start() {
    server = await createServer({
      root,
      configFile: false,
      logLevel: 'silent',
      server: { host: '127.0.0.1', port: 0 },
      plugins: [oriel({ input: 'resources/js/app.js', types: false, refresh: false })],
    })
    await server.listen()
    const address = server.httpServer!.address() as { port: number }
    return `http://127.0.0.1:${address.port}`
  }

  test('writes public/hot with its URL', async () => {
    const url = await start()
    expect(readFileSync(join(root, 'public', 'hot'), 'utf8')).toBe(url)
    expect(new Vite(new Application(root)).tags('resources/js/app.js').toHtml()).toBe(
      `<script type="module" src="${url}/@vite/client" data-navigate-track></script><script type="module" src="${url}/resources/js/app.js" data-navigate-track></script>`,
    )
  })

  test('asset URLs in served modules point at the dev server', async () => {
    const url = await start()
    const code = await (await fetch(`${url}/resources/img/logo.svg?import`)).text()
    expect(code).toContain(`${url}/resources/img/logo.svg`)
    expect(code).not.toContain(PLACEHOLDER_ORIGIN)
  })

  test('answers /index.html with a 404 page that points at the Oriel server, run with --watch', async () => {
    const url = await start()
    const response = await fetch(`${url}/index.html`)
    expect(response.status).toBe(404)
    const page = await response.text()
    expect(page).toContain('This is the Vite development server')
    expect(page).toContain('<code>node oriel serve --watch</code>')
  })
})

describe('framework plugins', () => {
  test.each(['react', 'vue', 'svelte', 'solid'] as const)('loads the %s plugin', async (framework) => {
    const plugins = await frameworkPlugin(framework)
    expect(plugins.length).toBeGreaterThan(0)
    expect(plugins.every((plugin) => typeof plugin.name === 'string')).toBe(true)
  })

  test('a missing plugin fails with the install command', async () => {
    // The plugin is installed in the monorepo: make the copy @orieljs/vite resolves fail to load, as in an app without it.
    const installed = createRequire(join(import.meta.dirname, '../../src/Oriel/Vite/package.json')).resolve('@analogjs/vite-plugin-angular')
    vi.resetModules()
    vi.doMock(installed, () => {
      throw new Error("Cannot find package '@analogjs/vite-plugin-angular'")
    })
    try {
      const vite = await import('@orieljs/vite')
      await expect(vite.frameworkPlugin('angular')).rejects.toThrow(vite.FrameworkPluginError)
      await expect(vite.frameworkPlugin('angular')).rejects.toThrow('npm install -D @analogjs/vite-plugin-angular@2.7.5')
    } finally {
      vi.doUnmock(installed)
      vi.resetModules()
    }
  })

  test('oriel() adds the framework and @inertiajs/vite plugins only for an Inertia app', () => {
    // Each list ends with oriel:obfuscate-off: without obfuscate, a build removes an earlier build's class map.
    expect((oriel({ input: 'a.js', types: false, refresh: false }) as Plugin[]).map((plugin) => plugin.name)).toEqual(['oriel', 'oriel:obfuscate-off'])
    const withFramework = oriel({ input: 'a.js', framework: 'vue', types: false, refresh: false })
    expect(withFramework).toHaveLength(5)
    expect((withFramework[2] as Plugin).name).toBe('@inertiajs/vite')
    expect((withFramework[3] as Plugin).name).toBe('oriel:entries')
    expect((withFramework[4] as Plugin).name).toBe('oriel:obfuscate-off')
  })
})

describe('Oriel Inertia adapters', () => {
  /**
   * @inertiajs/vite's transform, as oriel() configures it. It finds the adapter by the import in the entry, whatever
   * the `framework` option (React here, so the Angular plugin is never loaded and SSR stays on).
   */
  function inertiaTransform() {
    const plugin = oriel({ input: 'a.js', framework: 'react', types: false, refresh: false })[2] as Plugin
    return (code: string, id: string, ssr: boolean) =>
      (plugin.transform as (code: string, id: string, options: { ssr: boolean }) => string | null)(code, id, { ssr })
  }
  const entry = (pkg: string) => `import { createInertiaApp } from '${pkg}'\n\ncreateInertiaApp({ pages: './pages' })\n`

  test.each([
    ['react', '@orieljs/inertia-react', "import { renderToString } from 'react-dom/server'"],
    ['vue', '@orieljs/inertia-vue', "import { renderToString } from 'vue/server-renderer'"],
    ['svelte', '@orieljs/inertia-svelte', "import { render as renderToString } from 'svelte/server'"],
  ] as const)('the %s SSR entry gets the adapter server bootstrap', (_framework, pkg, renderer) => {
    const code = inertiaTransform()(entry(pkg), '/app/resources/js/ssr.ts', true)!
    expect(code).toContain(`import createServer from '${pkg}/server'`)
    expect(code).toContain(renderer)
    expect(code).toContain('const renderPage = (page) => rendering.run(page.url, () => render(page, renderToString))')
    expect(code).toContain('createServer(renderPage')
    expect(code).toContain('export default renderPage')
  })

  test('the Solid SSR entry calls the adapter render function itself (no renderer)', () => {
    const code = inertiaTransform()(entry('@orieljs/inertia-solid'), '/app/resources/js/ssr.tsx', true)!
    expect(code).toContain("import createServer from '@orieljs/inertia-solid/server'")
    expect(code).toContain('const renderPage = (page) => rendering.run(page.url, () => render(page))')
    expect(code).toContain('createServer(renderPage')
    expect(code).toContain('export default renderPage')
    expect(code).not.toContain('renderToString')
  })

  test.each(['@orieljs/inertia-react', '@orieljs/inertia-vue', '@orieljs/inertia-svelte', '@orieljs/inertia-solid'])(
    '%s: each render publishes its page URL for currentRoute()',
    (pkg) => {
      const code = inertiaTransform()(entry(pkg), '/app/resources/js/ssr.ts', true)!
      expect(code).toContain("import { AsyncLocalStorage } from 'node:async_hooks'")
      expect(code).toContain("globalThis[Symbol.for('oriel:inertia.rendering-url')] = () => rendering.getStore()")
      expect(code).toContain('rendering.run(page.url, ')
    },
  )

  test.each(['@orieljs/inertia-react', '@orieljs/inertia-vue', '@orieljs/inertia-svelte', '@orieljs/inertia-solid'])(
    '%s: the SSR server listens on INERTIA_SSR_PORT, 13714 by default',
    (pkg) => {
      const code = inertiaTransform()(entry(pkg), '/app/resources/js/ssr.ts', true)!
      expect(code).toMatch(/createServer\((renderPage|render), \{ port: Number\(process\.env\.INERTIA_SSR_PORT \|\| 13714\) \}\)/)
    },
  )

  test('Angular has no SSR bootstrap', () => {
    const code = inertiaTransform()(entry('@orieljs/inertia-angular'), '/app/resources/js/app.ts', true)!
    expect(code).not.toContain('createServer')
  })

  test.each([
    ['react', '@orieljs/inertia-react', ['.tsx', '.jsx'], true],
    ['vue', '@orieljs/inertia-vue', ['.vue'], true],
    ['svelte', '@orieljs/inertia-svelte', ['.svelte'], false],
    ['solid', '@orieljs/inertia-solid', ['.tsx', '.jsx'], true],
    ['angular', '@orieljs/inertia-angular', ['.component.ts'], true],
  ] as const)('the %s pages shorthand resolves its page files', (_framework, pkg, extensions, extractDefault) => {
    const code = inertiaTransform()(entry(pkg), '/app/resources/js/app.ts', false)!
    expect(code).toContain("import.meta.glob('./pages/**/*")
    for (const extension of extensions) expect(code).toContain(`${extension}\`]`)
    expect(code).toContain(extractDefault ? 'return module.default ?? module' : 'return module\n')
  })

  test('the official adapters keep their own configurations', () => {
    const code = inertiaTransform()(entry('@inertiajs/react'), '/app/resources/js/ssr.tsx', true)!
    expect(code).toContain("import createServer from '@inertiajs/react/server'")
  })
})

describe('refresh and types', () => {
  function fakeServer() {
    const handlers: Record<string, Array<(file: string) => void>> = {}
    const sent: unknown[] = []
    return {
      sent,
      emit: (event: string, file: string) => handlers[event]?.forEach((handler) => handler(file)),
      server: {
        config: { root, logger: { warn: () => undefined, error: () => undefined } },
        watcher: { add: () => undefined, on: (event: string, handler: (file: string) => void) => ((handlers[event] ??= []).push(handler)) },
        hot: { send: (payload: unknown) => sent.push(payload) },
      },
    }
  }

  test('a change under routes/ or resources/views/ reloads the page', () => {
    const fake = fakeServer()
    ;(refreshPlugin(['routes/**', 'resources/views/**']).configureServer as (server: unknown) => void)(fake.server)
    fake.emit('change', join(root, 'routes', 'web.ts'))
    fake.emit('change', join(root, 'resources', 'js', 'app.js'))
    fake.emit('change', join(root, 'resources', 'views', 'app.tsx'))
    expect(fake.sent).toEqual([{ type: 'full-reload', path: '*' }, { type: 'full-reload', path: '*' }])
  })

  test('buildStart writes the page types and runs route:types', async () => {
    const vitest = process.env.VITEST
    delete process.env.VITEST
    try {
      const commands: Array<[string[], string]> = []
      const plugin = typesPlugin({ command: ['node', 'oriel', 'route:types'] }, async (command, cwd) => {
        commands.push([command, cwd])
        return 0
      })
      ;(plugin.configResolved as (config: { root: string }) => void)({ root })
      await (plugin.buildStart as (this: { warn(message: string): void }) => Promise<void>).call({ warn: () => undefined })
      expect(existsSync(join(root, 'resources', 'js', 'oriel', 'pages.d.ts'))).toBe(true)
      expect(commands).toEqual([[['node', 'oriel', 'route:types'], root]])
    } finally {
      process.env.VITEST = vitest
    }
  }, 60_000)

  test('an SSR build writes no types: the client build before it has', async () => {
    const vitest = process.env.VITEST
    delete process.env.VITEST
    try {
      const commands: string[][] = []
      const plugin = typesPlugin({}, async (command) => {
        commands.push(command)
        return 0
      })
      ;(plugin.configResolved as (config: { root: string; command: string; build: { ssr: string } }) => void)({ root, command: 'build', build: { ssr: 'resources/js/ssr.js' } })
      await (plugin.buildStart as (this: { warn(message: string): void }) => Promise<void>).call({ warn: () => undefined })
      expect(existsSync(join(root, 'resources', 'js', 'oriel', 'pages.d.ts'))).toBe(false)
      expect(commands).toEqual([])
    } finally {
      process.env.VITEST = vitest
    }
  })

  test('vite build --app writes the types once: in the client environment, not again in the SSR one', async () => {
    const vitest = process.env.VITEST
    delete process.env.VITEST
    try {
      const commands: string[][] = []
      const plugin = typesPlugin({}, async (command) => {
        commands.push(command)
        return 0
      })
      type Context = { warn(message: string): void; environment: { name: string; config: { consumer: 'client' | 'server' } } }
      const buildStart = plugin.buildStart as (this: Context) => Promise<void>
      // One build for both environments: configResolved sees the shared config, buildStart runs per environment.
      ;(plugin.configResolved as (config: { root: string; command: string; build: { ssr?: string } }) => void)({ root, command: 'build', build: {} })
      await buildStart.call({ warn: () => undefined, environment: { name: 'ssr', config: { consumer: 'server' } } })
      expect(commands).toEqual([])
      await buildStart.call({ warn: () => undefined, environment: { name: 'client', config: { consumer: 'client' } } })
      expect(commands).toHaveLength(1)
      expect(existsSync(join(root, 'resources', 'js', 'oriel', 'pages.d.ts'))).toBe(true)
    } finally {
      process.env.VITEST = vitest
    }
  }, 60_000)
})
