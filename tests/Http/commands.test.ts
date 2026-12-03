import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo, type Server } from 'node:net'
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
  CORS_CONFIG_STUB,
  filterRouteList,
  formatRouteList,
  HttpServiceProvider,
  registerHttpCommands,
  routeListRows,
  type RunningServer,
  type ServeOptions,
} from '@orieljs/http'
import { BaseRouter } from '@orieljs/routing'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { serverEnvironment } from '../../src/Oriel/Http/watch/environment'
import type { WatchedServerOptions } from '../../src/Oriel/Http/watch/WatchedServer'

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
  bootstrap = async () => undefined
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
  test('HttpServiceProvider registers serve, route:list, export, install:api, down and up when a ConsoleKernel is bound', async () => {
    const app = new Application('/tmp/oriel-http-commands')
    app.instance(ConfigRepository, new Repository({}))
    const cli = new FakeConsole()
    app.instance(ConsoleKernel, cli)
    await app.register(HttpServiceProvider)
    await app.boot()
    expect([...cli.commands.keys()]).toEqual(['serve', 'route:list', 'export', 'install:api', 'down', 'up'])
    expect(cli.commands.get('down')!.purpose).toBe('Put the application into maintenance / demo mode')
    expect(cli.commands.get('up')!.purpose).toBe('Bring the application out of maintenance mode')
    expect(cli.commands.get('export')!.purpose).toBe("Export the application's pages as static files")
    expect(cli.commands.get('route:list')!.purpose).toBe('List all registered routes')
    expect(cli.commands.get('serve')!.signature).toContain('{--host= : The host address to serve the application on}')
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
          workers: 1,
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

  test('serve without --host passes no hostname, so serve() resolves it', async () => {
    const { app, cli } = appWithRoutes()
    const calls: ServeOptions[] = []
    registerHttpCommands(cli, app, {
      serve: async (_app: AppContract, options: ServeOptions) => {
        calls.push(options)
        return { runtime: 'node', hostname: 'h', port: 1, url: 'http://h:1', workers: 1, close: async () => undefined, closed: Promise.resolve() }
      },
    })
    await cli.run('serve', { host: null, port: '8080' })
    expect(calls[0]!.hostname).toBeUndefined()
  })

  test("serve --workers=4 passes 4 and --workers=auto passes 'auto', and announces the workers", async () => {
    const { app, cli } = appWithRoutes()
    const calls: ServeOptions[] = []
    registerHttpCommands(cli, app, {
      serve: async (_app: AppContract, options: ServeOptions) => {
        calls.push(options)
        const workers = options.workers === 'auto' ? 8 : (options.workers ?? 1)
        const server: RunningServer = { runtime: 'node', hostname: 'h', port: 1, url: 'http://h:1', workers, close: async () => undefined, closed: Promise.resolve() }
        options.onListen?.(server)
        return server
      },
    })
    const four = await cli.run('serve', { workers: '4' })
    expect(four.lines[0]).toBe('info: Server running on [http://h:1] with 4 workers.')
    await cli.run('serve', { workers: 'auto' })
    await cli.run('serve', {})
    expect(calls.map((options) => options.workers)).toEqual([4, 'auto', undefined])
  })

  test('--workers=x fails, and so does --watch with --workers', async () => {
    const { app, cli } = appWithRoutes()
    registerHttpCommands(cli, app, { serve: () => Promise.reject(new Error('never called')), watch: () => Promise.reject(new Error('never called')) })
    expect(await cli.run('serve', { workers: 'x' })).toEqual({ code: 1, lines: ['error: The --workers option must be a number or auto.'] })
    expect(await cli.run('serve', { workers: '2', watch: true })).toEqual({ code: 1, lines: ['error: serve --watch runs one process: leave --workers out.'] })
  })

  test('rejects a port that is not a number', async () => {
    const { app, cli } = appWithRoutes()
    registerHttpCommands(cli, app, { serve: () => Promise.reject(new Error('never called')) })
    expect(await cli.run('serve', { port: 'abc' })).toEqual({ code: 1, lines: ['error: The --port option must be a number.'] })
    expect(await cli.run('serve', { port: 'abc', watch: true })).toEqual({ code: 1, lines: ['error: The --port option must be a number.'] })
  })
})

describe('serve --watch', () => {
  const taken: Server[] = []
  const savedPort = process.env.PORT
  afterEach(async () => {
    await Promise.all(taken.splice(0).map((server) => new Promise((resolve) => server.close(resolve))))
    if (savedPort === undefined) delete process.env.PORT
    else process.env.PORT = savedPort
  })

  /** Registers the commands with a WatchedServer stand-in that records its options and returns `code`. */
  function watching(code = 0, base = '/tmp/oriel-http-commands') {
    const { app, cli } = appWithRoutes(base)
    const runs: WatchedServerOptions[] = []
    registerHttpCommands(cli, app, {
      serve: () => Promise.reject(new Error("serve() is the child process's job")),
      watch: async (options) => {
        runs.push(options)
        return code
      },
    })
    return { cli, runs }
  }

  async function occupiedPort(): Promise<number> {
    const server = createServer()
    taken.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    return (server.address() as AddressInfo).port
  }

  test('the option and its help', () => {
    const { cli } = watching()
    expect(cli.commands.get('serve')!.signature).toContain('{--watch : Automatically restart the server when the application is modified}')
  })

  const withArgv = async <T>(argv: string[], run: () => Promise<T>) => {
    const saved = process.argv
    process.argv = [saved[0]!, saved[1]!, ...argv]
    try {
      return await run()
    } finally {
      process.argv = saved
    }
  }

  test('serve --watch --env=staging passes --env and APP_ENV to its server', async () => {
    for (const argv of [['serve', '--watch', '--env=staging'], ['--env', 'staging', 'serve', '--watch']]) {
      const { cli, runs } = watching()
      await withArgv(argv, () => cli.run('serve', { host: '127.0.0.1', port: '0', watch: true }))
      expect(runs[0]!.command.slice(-4, -2)).toEqual(['serve', '--env=staging'])
      expect(runs[0]!.env.APP_ENV).toBe('staging')
    }
  })

  // Guard: passes before and after.
  test('without --env the server gets no --env, and the APP_ENV it started with', async () => {
    const { cli, runs } = watching()
    await withArgv(['serve', '--watch'], () => cli.run('serve', { host: '127.0.0.1', port: '0', watch: true }))
    expect(runs[0]!.command.some((token) => token.startsWith('--env'))).toBe(false)
    expect(runs[0]!.env.APP_ENV).toBe(serverEnvironment().APP_ENV)
  })

  test('runs serve in a child process on the same runtime, with the host and port, from this folder', async () => {
    const { cli, runs } = watching(0)
    const { code, lines } = await cli.run('serve', { host: '0.0.0.0', port: '0', watch: true })
    expect(code).toBe(0)
    expect(lines).toEqual([])
    expect(runs).toHaveLength(1)
    const [run] = runs
    const port = Number(run!.command.at(-1)!.replace('--port=', ''))
    expect(port).toBeGreaterThan(0)
    expect(run!.command).toEqual([process.execPath, ...process.execArgv, process.argv[1], 'serve', '--host=0.0.0.0', `--port=${port}`])
    expect(run!.cwd).toBe(process.cwd())
    expect(run!.env.PATH).toBe(process.env.PATH)
  })

  test('serve --watch gives its child the resolved host', async () => {
    const { cli, runs } = watching()
    vi.stubEnv('HOST', '0.0.0.0')
    try {
      await cli.run('serve', { host: null, port: '0', watch: true })
    } finally {
      vi.unstubAllEnvs()
    }
    expect(runs[0]!.command.at(-2)).toBe('--host=0.0.0.0')
  })

  test('without --port it takes PORT (then SERVER_PORT, then 8000), resolved once so every restart uses it', async () => {
    const { cli, runs } = watching()
    const free = await occupiedPort()
    await new Promise((resolve) => taken.pop()!.close(resolve))
    process.env.PORT = String(free)
    await cli.run('serve', { host: '127.0.0.1', port: null, watch: true })
    expect(runs[0]!.command.slice(-2)).toEqual(['--host=127.0.0.1', `--port=${free}`])
  })

  test('a port in use fails at once, with the message Laravel shows, and starts nothing', async () => {
    const { cli, runs } = watching()
    const port = await occupiedPort()
    expect(await cli.run('serve', { host: '127.0.0.1', port: String(port), watch: true })).toEqual({
      code: 1,
      lines: [`error: Failed to listen on 127.0.0.1:${port} (reason: Address already in use)`],
    })
    expect(runs).toEqual([])
  })

  test("returns the watcher's exit code", async () => {
    const { cli } = watching(3)
    expect((await cli.run('serve', { port: '0', watch: true })).code).toBe(3)
  })

  test("the watcher's messages go to the command's output", async () => {
    const { app, cli } = appWithRoutes()
    registerHttpCommands(cli, app, {
      watch: async (options) => {
        options.info('Application change detected in [routes/web.ts]. Restarting server...')
        options.error('The server stopped (exit code 1). Waiting for changes before restarting...')
        return 0
      },
    })
    expect((await cli.run('serve', { port: '0', watch: true })).lines).toEqual([
      'info: Application change detected in [routes/web.ts]. Restarting server...',
      'error: The server stopped (exit code 1). Waiting for changes before restarting...',
    ])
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
      'info: Published CORS config file.',
      'info: API scaffolding installed.',
    ])
  })

  test("install:api writes config/cors.ts when it's missing and leaves one that exists", async () => {
    const { base, cli } = project(BOOTSTRAP)
    await cli.run('install:api')
    expect(readFileSync(join(base, 'config/cors.ts'), 'utf8')).toBe(CORS_CONFIG_STUB)
    writeFileSync(join(base, 'config/cors.ts'), '// mine\n')
    const again = await cli.run('install:api', { force: true })
    expect(readFileSync(join(base, 'config/cors.ts'), 'utf8')).toBe('// mine\n')
    expect(again.lines).not.toContain('info: Published CORS config file.')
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
    expect(lines[2]).toMatch(/^warn: Unable to automatically add API route definition to bootstrap file\./)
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
