import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ConfigRepository,
  ConsoleKernel,
  ExceptionHandler,
  HttpKernel,
  Redirector,
  ResponseFactory,
  Router,
  type Application as AppContract,
  type ClosureCommand,
  type CommandContext,
  type OptionValue,
} from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import {
  addApiRouting,
  API_ROUTES_STUB,
  filterRouteList,
  formatRouteList,
  HttpServiceProvider,
  registerHttpCommands,
  routeListRows,
  type RunningServer,
  type ServeOptions,
} from '@orieljs/http'
import { BaseRouter } from '@orieljs/routing'
import { afterEach, describe, expect, test } from 'vitest'

const dirs: string[] = []
afterEach(() => {
  Container.setInstance(undefined)
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

type Handler = (this: CommandContext, ...args: unknown[]) => number | void | Promise<number | void>
interface Entry { signature: string; handler: Handler; purpose?: string }

/** A closure command over fixed option values that records its output (Console's ClosureCommand, reduced). */
function closureCommand(entry: Entry, options: Record<string, unknown>, lines: string[]): ClosureCommand {
  return {
    signature: entry.signature,
    description: entry.purpose ?? '',
    handle: () => 0,
    argument: () => undefined,
    arguments: () => ({}),
    option: (key) => options[key] as OptionValue,
    options: () => options as Record<string, OptionValue>,
    info: (message) => void lines.push(`info: ${message}`),
    line: (message = '') => void lines.push(message),
    comment: (message) => void lines.push(`comment: ${message}`),
    warn: (message) => void lines.push(`warn: ${message}`),
    error: (message) => void lines.push(`error: ${message}`),
    newLine: (count = 1) => void lines.push(...Array.from({ length: count }, () => '')),
    table: () => undefined,
    ask: async (_question, defaultValue = '') => defaultValue,
    secret: async () => '',
    confirm: async (_question, defaultValue = false) => defaultValue,
    choice: async (_question, choices, defaultIndex = 0) => choices[defaultIndex] ?? '',
    purpose(description) {
      entry.purpose = description
      return this
    },
  }
}

/** Records closure commands the way the Console component's kernel would receive them. */
class FakeConsole implements ConsoleKernel {
  readonly commands = new Map<string, Entry>()
  handle = async () => 0
  call = async () => 0
  output = () => ''
  all = () => ({})
  register() {}
  command(signature: string, handler: Handler): ClosureCommand {
    const entry: Entry = { signature, handler }
    this.commands.set(signature.split(' ')[0]!, entry)
    return closureCommand(entry, {}, [])
  }

  /** Runs a command with `this` as a CommandContext over `options`, capturing the output. */
  async run(name: string, options: Record<string, unknown> = {}): Promise<{ code: number | void; lines: string[] }> {
    const lines: string[] = []
    const entry = this.commands.get(name)!
    const code = await entry.handler.call(closureCommand(entry, options, lines))
    return { code, lines }
  }
}

class PostController {
  show() { return 'x' }
}

function appWithRoutes(base = '/tmp/oriel-http-commands') {
  const app = new Application(base)
  const router = new BaseRouter(app)
  app.instance(Router, router)
  const cli = new FakeConsole()
  return { app, router, cli }
}

describe('registration', () => {
  test('HttpServiceProvider registers serve, route:list and install:api when a ConsoleKernel is bound', async () => {
    const app = new Application('/tmp/oriel-http-commands')
    app.instance(ConfigRepository, new Repository({}))
    const cli = new FakeConsole()
    app.instance(ConsoleKernel, cli)
    await app.register(HttpServiceProvider)
    await app.boot()
    expect([...cli.commands.keys()]).toEqual(['serve', 'route:list', 'install:api'])
    expect(cli.commands.get('route:list')!.purpose).toBe('List all registered routes')
    expect(cli.commands.get('serve')!.signature).toContain('{--host=127.0.0.1 : The host address to serve the application on}')
  })

  // Without a ConsoleKernel bound, the provider's own bindings still land and nothing command-related happens.
  test('without a ConsoleKernel the provider boots without registering anything', async () => {
    const app = new Application('/tmp/oriel-http-commands')
    app.instance(ConfigRepository, new Repository({}))
    await app.register(HttpServiceProvider)
    await expect(app.boot()).resolves.toBeUndefined()
    expect(app.bound(ConsoleKernel)).toBe(false)
    expect(app.bound(HttpKernel)).toBe(true)
    expect(app.bound(ExceptionHandler)).toBe(true)
    expect(app.bound(ResponseFactory)).toBe(true)
    expect(app.bound(Redirector)).toBe(true)
  })
})

describe('serve', () => {
  test('passes --host and --port to serve(), announces the URL and waits until the server closes', async () => {
    const { app, cli } = appWithRoutes()
    const calls: ServeOptions[] = []
    registerHttpCommands(cli, app, {
      serve: async (_app: AppContract, options: ServeOptions) => {
        calls.push(options)
        const server: RunningServer = {
          runtime: 'node',
          hostname: options.hostname!,
          port: options.port ?? 8000,
          url: `http://${options.hostname}:${options.port ?? 8000}`,
          close: async () => undefined,
          closed: Promise.resolve(),
        }
        options.onListen?.(server)
        return server
      },
    })
    const { code, lines } = await cli.run('serve', { host: '0.0.0.0', port: '8080' })
    expect(code).toBe(0)
    expect(calls.map(({ hostname, port }) => ({ hostname, port }))).toEqual([{ hostname: '0.0.0.0', port: 8080 }])
    expect(lines).toEqual(['info: Server running on [http://0.0.0.0:8080].', 'Press Ctrl+C to stop the server'])

    await cli.run('serve', { host: '127.0.0.1', port: null })
    expect(calls[1]!.port).toBeUndefined()
  })

  test('rejects a port that is not a number', async () => {
    const { app, cli } = appWithRoutes()
    registerHttpCommands(cli, app, { serve: () => Promise.reject(new Error('never called')) })
    expect(await cli.run('serve', { port: 'abc' })).toEqual({ code: 1, lines: ['error: The --port option must be a number.'] })
  })
})

describe('route:list', () => {
  function listed() {
    const { app, router, cli } = appWithRoutes()
    router.get('/', () => 'home')
    router.get('/posts/{post}', [PostController, 'show']).name('posts.show').middleware('web', 'auth')
    router.post('/api/login', () => 'x').name('login')
    registerHttpCommands(cli, app, { terminalWidth: () => 72 })
    return { router, cli }
  }

  test('rows are sorted by URI and describe methods, names, actions and middleware', () => {
    const { router } = listed()
    expect(routeListRows(router.getRoutes())).toEqual([
      { method: 'GET|HEAD', uri: '/', name: null, action: 'Closure', middleware: [] },
      { method: 'POST', uri: 'api/login', name: 'login', action: 'Closure', middleware: [] },
      { method: 'GET|HEAD', uri: 'posts/{post}', name: 'posts.show', action: 'PostController@show', middleware: ['web', 'auth'] },
    ])
  })

  test('prints the Laravel layout with a route count', async () => {
    const { cli } = listed()
    const { code, lines } = await cli.run('route:list')
    expect(code).toBe(0)
    expect(lines).toEqual([
      '  GET|HEAD       / ...................................................',
      '  POST           api/login ..................................... login',
      '  GET|HEAD       posts/{post} ....... posts.show › PostController@show',
      '',
      '                                                    Showing [3] routes',
    ])
    expect(lines.filter((line) => line !== '').every((line) => line.length === 70)).toBe(true)
  })

  test('filters by method, name, path and except-path, reverses, and prints JSON', async () => {
    const { cli } = listed()
    const json = async (options: Record<string, unknown>) =>
      (JSON.parse((await cli.run('route:list', { ...options, json: true })).lines[0]!) as Array<{ uri: string }>).map((row) => row.uri)
    expect(await json({ method: 'post' })).toEqual(['api/login'])
    expect(await json({ name: 'posts' })).toEqual(['posts/{post}'])
    expect(await json({ path: 'api' })).toEqual(['api/login'])
    expect(await json({ 'except-path': 'api,posts' })).toEqual(['/'])
    expect(await json({ reverse: true })).toEqual(['posts/{post}', 'api/login', '/'])
    expect(await cli.run('route:list', { name: 'nope' })).toEqual({
      code: 0,
      lines: ["error: Your application doesn't have any routes matching the given criteria."],
    })
    expect(filterRouteList(routeListRows([]), {})).toEqual([])
  })

  test('an app without routes says so', async () => {
    const { app, cli } = appWithRoutes()
    registerHttpCommands(cli, app)
    expect((await cli.run('route:list')).lines).toEqual(["error: Your application doesn't have any routes."])
  })

  test('formatRouteList shows only the name for closures and says "route" for one', () => {
    expect(formatRouteList([{ method: 'GET|HEAD', uri: 'up', name: null, action: 'Closure', middleware: [] }], 40)).toEqual([
      '  GET|HEAD       up ..................',
      '',
      '                     Showing [1] route',
    ])
  })
})

describe('install:api', () => {
  const BOOTSTRAP = `import { dirname } from 'node:path'
import { Application } from '@orieljs/framework'
import providers from './providers'

const app = await Application.configure({ basePath: dirname(import.meta.dirname) })
  .withRouting({
    web: 'routes/web.ts',
    health: '/up',
  })
  .withProviders(providers)
  .create()

export default app
`

  function project(bootstrap: string | undefined) {
    const base = mkdtempSync(join(tmpdir(), 'oriel-install-api-'))
    dirs.push(base)
    if (bootstrap !== undefined) {
      mkdirSync(join(base, 'bootstrap'))
      writeFileSync(join(base, 'bootstrap/app.ts'), bootstrap)
    }
    const { app, cli } = appWithRoutes(base)
    registerHttpCommands(cli, app)
    return { base, cli }
  }

  test('writes routes/api.ts and registers it in withRouting()', async () => {
    const { base, cli } = project(BOOTSTRAP)
    const { code, lines } = await cli.run('install:api')
    expect(code).toBe(0)
    expect(readFileSync(join(base, 'routes/api.ts'), 'utf8')).toBe(API_ROUTES_STUB)
    expect(readFileSync(join(base, 'bootstrap/app.ts'), 'utf8')).toContain(
      "    web: 'routes/web.ts',\n    api: 'routes/api.ts',\n    health: '/up',",
    )
    expect(lines).toEqual([
      'info: Published API routes file.',
      'info: API scaffolding installed. Run [oriel migrate] to create the personal access tokens table.',
    ])
  })

  test('keeps an existing routes/api.ts unless --force, and never adds api twice', async () => {
    const { base, cli } = project(BOOTSTRAP)
    await cli.run('install:api')
    writeFileSync(join(base, 'routes/api.ts'), '// mine\n')
    const again = await cli.run('install:api')
    expect(again.lines[0]).toBe('error: API routes file already exists.')
    expect(readFileSync(join(base, 'routes/api.ts'), 'utf8')).toBe('// mine\n')
    expect(readFileSync(join(base, 'bootstrap/app.ts'), 'utf8').match(/api: 'routes\/api\.ts'/g)).toHaveLength(1)
    await cli.run('install:api', { force: true })
    expect(readFileSync(join(base, 'routes/api.ts'), 'utf8')).toBe(API_ROUTES_STUB)
  })

  test('warns when there is no bootstrap/app.ts to update', async () => {
    const { cli } = project(undefined)
    const { lines } = await cli.run('install:api')
    expect(lines[1]).toMatch(/^warn: Unable to automatically add API route definition to bootstrap file\./)
  })

  test('addApiRouting handles the usual bootstrap shapes', () => {
    expect(addApiRouting(`.withRouting({ web: 'routes/web.ts' })`)).toBe(`.withRouting({ api: 'routes/api.ts', web: 'routes/web.ts' })`)
    expect(addApiRouting(`  .withRouting({\n    web: 'routes/web.ts'\n  })`)).toBe(
      `  .withRouting({\n    web: 'routes/web.ts',\n    api: 'routes/api.ts',\n  })`,
    )
    expect(addApiRouting(`  .withRouting({\n    web: 'routes/web.ts',\n    // api: 'routes/api.ts',\n  })`)).toBe(
      `  .withRouting({\n    web: 'routes/web.ts',\n    api: 'routes/api.ts',\n  })`,
    )
    expect(addApiRouting(`Application.configure({ basePath })\n  .create()`)).toBe(
      `Application.configure({ basePath })\n  .withRouting({ api: 'routes/api.ts' })\n  .create()`,
    )
    const done = `.withRouting({ api: 'routes/api.ts', apiPrefix: 'v1' })`
    expect(addApiRouting(done)).toBe(done)
    expect(addApiRouting('export default {}')).toBeUndefined()
  })
})
