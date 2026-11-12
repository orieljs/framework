import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConfigRepository, ConsoleKernel } from '@orieljs/contracts'
import { HttpGateway, MIDDLEWARE_STUB, registerInertiaCommands, renderRoutesModule, renderServerRouteTypes, routeParameters, routeTable } from '@orieljs/inertia'
import ts from 'typescript'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { FIXTURE, InertiaTest } from './support/InertiaTest'

const t = InertiaTest.boot()
let output: string

beforeEach(() => {
  output = mkdtempSync(join(tmpdir(), 'oriel-inertia-'))
})

afterEach(() => rmSync(output, { recursive: true, force: true }))

describe('route:types', () => {
  test('writes the named routes and their parameter types', async () => {
    const file = join(output, 'routes.ts')
    await t.artisan('route:types', { '--output': file, '--server': join(output, 'server.d.ts') }).expectsOutputToContain('Route types for 1 named routes').assertExitCode(0)
    const source = readFileSync(file, 'utf8')
    expect(source).toContain("'posts.index': { uri: 'posts', methods: ['GET', 'HEAD'] },")
    expect(source).toContain("    'posts.index': Record<never, never>")
    const server = readFileSync(join(output, 'server.d.ts'), 'utf8')
    expect(server).toContain("declare module '@orieljs/framework' {")
    // Live's update endpoint (every app has it: Live is a default provider) stays out of the browser's table only.
    expect(source).not.toContain('live.update')
    expect(server).toContain("    'live.update': Record<never, never>")
  })

  test('inertia.types.except_routes defaults to live.* and vercel.*, also when the app sets other types options', async () => {
    const file = join(output, 'routes.ts')
    const server = join(output, 'server.d.ts')
    expect(t.app.make(ConfigRepository).get('inertia.types.except_routes')).toEqual(['live.*', 'vercel.*'])
    t.app.make(ConfigRepository).set('inertia.types', { routes: file })
    await t.artisan('route:types', { '--server': server }).assertExitCode(0)
    expect(readFileSync(file, 'utf8')).not.toContain('live.update')
    expect(readFileSync(file, 'utf8')).not.toContain('vercel.schedule')
  })

  test("except_routes: [] puts Live's and Vercel's endpoints back in the browser table", async () => {
    const file = join(output, 'routes.ts')
    t.app.make(ConfigRepository).set('inertia.types.except_routes', [])
    await t.artisan('route:types', { '--output': file, '--server': join(output, 'server.d.ts') }).expectsOutputToContain('Route types for 6 named routes').assertExitCode(0)
    expect(readFileSync(file, 'utf8')).toContain("'live.session': { uri: 'oriel/live/session', methods: ['GET', 'HEAD'] },")
    expect(readFileSync(file, 'utf8')).toContain("'vercel.schedule': { uri: '_oriel/schedule', methods: ['GET', 'HEAD'] },")
    expect(readFileSync(file, 'utf8')).toContain("'live.update': { uri: 'oriel/live/update', methods: ['POST'] },")
    expect(readFileSync(file, 'utf8')).toContain("'live.upload-file': { uri: 'oriel/live/upload-file', methods: ['POST'] },")
    expect(readFileSync(file, 'utf8')).toContain("'live.preview-file': { uri: 'oriel/live/preview-file/{filename}', methods: ['GET', 'HEAD'] },")
  })

  test('routeTable() skips unnamed routes and the except patterns', () => {
    const route = (name: string | undefined, uri: string) => ({ uri, methods: ['GET', 'HEAD'], getName: () => name }) as never
    const table = routeTable([route('b.show', 'b/{b}'), route(undefined, 'x'), route('admin.home', 'admin'), route('a', '/')], ['admin.*'])
    expect(Object.keys(table)).toEqual(['a', 'b.show'])
  })

  test('routeParameters() reads optional and bound parameters', () => {
    expect(routeParameters('posts/{post:slug}/comments/{comment?}')).toEqual([
      { name: 'post', optional: false, field: 'slug' },
      { name: 'comment', optional: true, field: undefined },
    ])
  })

  test('renderRoutesModule() types required and optional parameters', () => {
    const source = renderRoutesModule({ 'posts.show': { uri: 'posts/{post}/{tab?}', methods: ['GET', 'HEAD'] } })
    expect(source).toContain("    'posts.show': { post: RouteParameter; tab?: RouteParameter }")
    expect(source).toContain("export const routes = defineRoutes({\n  'posts.show': { uri: 'posts/{post}/{tab?}', methods: ['GET', 'HEAD'] },\n})")
  })

  test('escapes line terminators in route names and URIs', () => {
    const table = { 'odd\nname\r\u2028\u2029': { uri: 'a\nb\u2028', methods: ['GET'] } }
    for (const source of [renderRoutesModule(table), renderServerRouteTypes(table)]) {
      expect(source).toContain("'odd\\nname\\r\\u2028\\u2029'")
      expect(source).not.toMatch(/[\r\u2028\u2029]/)
      const { diagnostics } = ts.transpileModule(source, { reportDiagnostics: true })
      expect(diagnostics?.map((diagnostic) => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))).toEqual([])
    }
    expect(renderRoutesModule(table)).toContain("uri: 'a\\nb\\u2028'")
  })
})

describe('inertia:types', () => {
  test('delegates to @orieljs/vite/types and prints its warnings', async () => {
    const calls: unknown[] = []
    const pageTypes = async () => ({
      generatePageTypes: async (options: { root: string; output: string }) => {
        calls.push(options)
        return { output: options.output, pages: 2, warnings: ['Page [Welcome] in routes/web.ts:3 is not in a controller.'] }
      },
    })
    registerInertiaCommands(t.app.make(ConsoleKernel), t.app, t.app.make(HttpGateway), { pageTypes })
    await t
      .artisan('inertia:types', { '--output': join(output, 'pages.d.ts') })
      .expectsOutputToContain('is not in a controller')
      .expectsOutputToContain('Page types for 2 pages')
      .assertExitCode(0)
    expect(calls).toEqual([{ root: FIXTURE, output: join(output, 'pages.d.ts') }])
  })

  test('fails with a hint when @orieljs/vite is missing', async () => {
    registerInertiaCommands(t.app.make(ConsoleKernel), t.app, t.app.make(HttpGateway), { pageTypes: async () => undefined })
    await t.artisan('inertia:types').expectsOutputToContain('needs @orieljs/vite').assertExitCode(1)
  })
})

describe('inertia:middleware', () => {
  test('writes the middleware stub, and refuses to overwrite it without --force', async () => {
    const file = join(FIXTURE, 'app', 'Http', 'Middleware', 'ShareProps.ts')
    try {
      await t.artisan('inertia:middleware', { name: 'ShareProps' }).assertExitCode(0)
      expect(readFileSync(file, 'utf8')).toBe(MIDDLEWARE_STUB.replace('{{ class }}', 'ShareProps'))
      await t.artisan('inertia:middleware', { name: 'ShareProps' }).expectsOutputToContain('already exists').assertExitCode(1)
      await t.artisan('inertia:middleware', { name: 'ShareProps', '--force': true }).assertExitCode(0)
    } finally {
      rmSync(file, { force: true })
    }
    expect(existsSync(file)).toBe(false)
  })
})

describe('inertia:middleware names', () => {
  test('rejects a name that is not a class identifier and writes nothing', async () => {
    const file = join(FIXTURE, 'app', 'Http', 'Evil.ts')
    await t.artisan('inertia:middleware', { name: '../Evil' }).expectsOutputToContain('not a valid class name').assertExitCode(1)
    expect(existsSync(file)).toBe(false)
  })
})

/** Replaces child_process.spawn for inertia:start-ssr: records each call and exits with `exit` (code, signal). */
function fakeSpawn(exit: [number | null, string | null] = [0, null]): Array<[string, string[], { env: NodeJS.ProcessEnv; stdio: unknown }]> {
  const spawned: Array<[string, string[], { env: NodeJS.ProcessEnv; stdio: unknown }]> = []
  const spawn = ((command: string, args: string[], options: { env: NodeJS.ProcessEnv; stdio: unknown }) => {
    spawned.push([command, args, options])
    const child = new EventEmitter()
    setTimeout(() => child.emit('exit', ...exit), 0)
    return child
  }) as never
  registerInertiaCommands(t.app.make(ConsoleKernel), t.app, t.app.make(HttpGateway), { spawn })
  return spawned
}

describe('SSR commands', () => {
  test('inertia:start-ssr runs the bundle with the configured runtime', async () => {
    const bundle = join(output, 'ssr.js')
    t.app.make(ConfigRepository).set('inertia.ssr.bundle', bundle)
    writeFileSync(bundle, '')
    const spawned = fakeSpawn()
    await t.artisan('inertia:start-ssr', { '--runtime': 'bun' }).assertExitCode(0)
    expect(spawned.map(([command, args]) => [command, args])).toEqual([['bun', [bundle]]])
  })

  test('inertia:start-ssr gives the bundle the port of inertia.ssr.url as INERTIA_SSR_PORT', async () => {
    const config = t.app.make(ConfigRepository)
    config.set('inertia.ssr.bundle', join(output, 'ssr.js'))
    writeFileSync(join(output, 'ssr.js'), '')
    const spawned = fakeSpawn()
    await t.artisan('inertia:start-ssr').assertExitCode(0)
    config.set('inertia.ssr.url', 'http://127.0.0.1:13822')
    await t.artisan('inertia:start-ssr').assertExitCode(0)
    config.set('inertia.ssr.url', 'http://ssr.internal')
    await t.artisan('inertia:start-ssr').assertExitCode(0)
    expect(spawned.map(([, , options]) => options.env.INERTIA_SSR_PORT)).toEqual(['13714', '13822', '80'])
    expect(spawned[0]![2].env.PATH).toBe(process.env.PATH)
    expect(spawned[0]![2].stdio).toBe('inherit')
  })

  test('inertia:start-ssr rejects an inertia.ssr.url that is not an http(s) URL and spawns nothing', async () => {
    const config = t.app.make(ConfigRepository)
    config.set('inertia.ssr.bundle', join(output, 'ssr.js'))
    writeFileSync(join(output, 'ssr.js'), '')
    const spawned = fakeSpawn()
    for (const url of ['localhost:13714', 'not a url']) {
      config.set('inertia.ssr.url', url)
      await t.artisan('inertia:start-ssr').expectsOutputToContain(`inertia.ssr.url [${url}] is not a URL.`).assertExitCode(1)
    }
    expect(spawned).toEqual([])
  })

  test('inertia:start-ssr fails without a bundle', async () => {
    await t.artisan('inertia:start-ssr').expectsOutputToContain('bundle not found').assertExitCode(1)
  })

  test('inertia:start-ssr exits 1 when its server dies by a signal', async () => {
    const bundle = join(output, 'ssr.js')
    t.app.make(ConfigRepository).set('inertia.ssr.bundle', bundle)
    writeFileSync(bundle, '')
    fakeSpawn([null, 'SIGKILL'])
    await t.artisan('inertia:start-ssr').assertExitCode(1)
  })

  test('inertia:stop-ssr says "Unable to connect to Inertia SSR server." and exits 1 when none runs', async () => {
    const probe = createServer()
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve))
    const free = (probe.address() as AddressInfo).port
    await new Promise((resolve) => probe.close(resolve))
    t.app.make(ConfigRepository).set('inertia.ssr.url', `http://127.0.0.1:${free}`)
    await t.artisan('inertia:stop-ssr').expectsOutputToContain('Unable to connect to Inertia SSR server.').assertExitCode(1)
  })

  test('inertia:stop-ssr says the server stopped when it drops the connection on its way out', async () => {
    const server = createServer((request, response) => {
      if (request.url === '/health') response.end('ok')
      else request.socket.destroy()
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    t.app.make(ConfigRepository).set('inertia.ssr.url', `http://127.0.0.1:${(server.address() as AddressInfo).port}`)
    try {
      await t.artisan('inertia:stop-ssr').expectsOutputToContain('Inertia SSR server stopped.').assertExitCode(0)
    } finally {
      server.close()
    }
  })

  test('inertia:check-ssr reports an unreachable server', async () => {
    t.app.make(ConfigRepository).set('inertia.ssr.url', 'http://127.0.0.1:1')
    await t.artisan('inertia:check-ssr').expectsOutputToContain('is not running').assertExitCode(1)
  })
})
