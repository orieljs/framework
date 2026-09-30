import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Application, Vite } from '@orieljs/foundation'
import { FrameworkPluginError, frameworkPlugin, oriel, PLACEHOLDER_ORIGIN, refreshPlugin, typesPlugin } from '@orieljs/vite'
import { build, createServer, type Plugin, type UserConfig, type ViteDevServer } from 'vite'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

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
    expect(tags).toContain(`<script type="module" src="/build/${entry.file}"></script>`)
    expect(tags).toContain(`<link rel="stylesheet" href="/build/${entry.css![0]}" />`)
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
      `<script type="module" src="${url}/@vite/client"></script><script type="module" src="${url}/resources/js/app.js"></script>`,
    )
  })

  test('asset URLs in served modules point at the dev server', async () => {
    const url = await start()
    const code = await (await fetch(`${url}/resources/img/logo.svg?import`)).text()
    expect(code).toContain(`${url}/resources/img/logo.svg`)
    expect(code).not.toContain(PLACEHOLDER_ORIGIN)
  })

  test('answers /index.html with a 404 page that points at the Oriel server', async () => {
    const url = await start()
    const response = await fetch(`${url}/index.html`)
    expect(response.status).toBe(404)
    expect(await response.text()).toContain('This is the Vite development server')
  })
})

describe('framework plugins', () => {
  test.each(['react', 'vue', 'svelte', 'solid'] as const)('loads the %s plugin', async (framework) => {
    const plugins = await frameworkPlugin(framework)
    expect(plugins.length).toBeGreaterThan(0)
    expect(plugins.every((plugin) => typeof plugin.name === 'string')).toBe(true)
  })

  test('a missing plugin fails with the install command', async () => {
    await expect(frameworkPlugin('angular')).rejects.toThrow(FrameworkPluginError)
    await expect(frameworkPlugin('angular')).rejects.toThrow('npm install -D @analogjs/vite-plugin-angular@2.7.5')
  })

  test('oriel() adds the framework and @inertiajs/vite plugins only for an Inertia app', () => {
    expect(oriel({ input: 'a.js', types: false, refresh: false })).toHaveLength(1)
    const withFramework = oriel({ input: 'a.js', framework: 'vue', types: false, refresh: false })
    expect(withFramework).toHaveLength(3)
    expect((withFramework[2] as Plugin).name).toBe('@inertiajs/vite')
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
})
