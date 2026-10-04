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
    await t.artisan('route:types', { '--output': file, '--server': join(output, 'server.d.ts') }).expectsOutputToContain('Route types for 2 named routes').assertExitCode(0)
    const source = readFileSync(file, 'utf8')
    expect(source).toContain("'posts.index': { uri: 'posts', methods: ['GET', 'HEAD'] },")
    expect(source).toContain("    'posts.index': Record<never, never>")
    // Live's update endpoint: LiveServiceProvider is a default provider, so every app has the route.
    expect(source).toContain("'live.update': { uri: 'oriel/live/update', methods: ['POST'] },")
    expect(readFileSync(join(output, 'server.d.ts'), 'utf8')).toContain("declare module '@orieljs/framework' {")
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

describe('SSR commands', () => {
  test('inertia:start-ssr runs the bundle with the configured runtime', async () => {
    const bundle = join(output, 'ssr.js')
    t.app.make(ConfigRepository).set('inertia.ssr.bundle', bundle)
    writeFileSync(bundle, '')
    const spawned: unknown[] = []
    const spawn = ((command: string, args: string[]) => {
      spawned.push([command, args])
      const child = new EventEmitter()
      setTimeout(() => child.emit('exit', 0), 0)
      return child
    }) as never
    registerInertiaCommands(t.app.make(ConsoleKernel), t.app, t.app.make(HttpGateway), { spawn })
    await t.artisan('inertia:start-ssr', { '--runtime': 'bun' }).assertExitCode(0)
    expect(spawned).toEqual([['bun', [bundle]]])
  })

  test('inertia:start-ssr fails without a bundle', async () => {
    await t.artisan('inertia:start-ssr').expectsOutputToContain('bundle not found').assertExitCode(1)
  })

  test('inertia:check-ssr reports an unreachable server', async () => {
    t.app.make(ConfigRepository).set('inertia.ssr.url', 'http://127.0.0.1:1')
    await t.artisan('inertia:check-ssr').expectsOutputToContain('is not running').assertExitCode(1)
  })
})
