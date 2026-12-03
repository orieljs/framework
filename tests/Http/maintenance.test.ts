import { createHmac } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ConfigRepository,
  ExceptionHandler,
  HttpKernel,
  MaintenanceMode,
  MiddlewareCallbacks,
  Router,
  RoutingPaths,
  ViewFactory,
  type MiddlewareConfigurator,
} from '@orieljs/contracts'
import { CacheServiceProvider } from '@orieljs/cache'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import { applyMiddlewareCallbacks, ErrorHandler, FileMaintenanceMode, HttpServiceProvider, registerMaintenanceCommands, type Kernel } from '@orieljs/http'
import { BufferedConsoleOutput, Kernel as ConsoleKernel, QueuedConsoleInput } from '@orieljs/console'
import { PipelineServiceProvider } from '@orieljs/pipeline'
import { BaseRouter } from '@orieljs/routing'
import { afterEach, describe, expect, test, vi } from 'vitest'

const dirs: string[] = []
afterEach(() => {
  Container.setInstance(undefined)
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})
const temp = () => {
  const dir = mkdtempSync(join(tmpdir(), 'oriel-down-'))
  dirs.push(dir)
  return dir
}

async function setup(options: { base?: string; app?: Record<string, unknown>; cache?: Record<string, unknown>; views?: Record<string, string> } = {}) {
  const base = options.base ?? temp()
  const app = new Application(base)
  app.instance(
    ConfigRepository,
    new Repository({ app: { env: 'production', debug: false, url: 'http://localhost', ...options.app }, ...(options.cache && { cache: options.cache }) }),
  )
  await app.register(PipelineServiceProvider)
  if (options.cache !== undefined) await app.register(CacheServiceProvider)
  const router = new BaseRouter(app)
  app.instance(Router, router)
  app.instance(RoutingPaths, { health: '/up', apiPrefix: 'api' })
  await app.register(HttpServiceProvider)
  app.instance(ExceptionHandler, new ErrorHandler(app))
  if (options.views !== undefined) {
    const views = options.views
    app.instance(ViewFactory, {
      exists: (name: string) => name in views,
      make: (name: string) => ({ render: async () => views[name]! }),
      share: () => undefined,
      renderToString: async () => '',
    } as unknown as ViewFactory)
  }
  router.get('/', () => 'home')
  router.get('/up', () => 'healthy')
  router.get('/status', () => 'status page')
  router.get('/webhooks/stripe', () => 'hook')
  const get = (path: string, headers: Record<string, string> = {}) => app.handle(new Request(`http://localhost${path}`, { headers }))
  return { app, base, get, mode: () => app.make(MaintenanceMode), kernel: app.make(HttpKernel) as Kernel }
}

const cookieFrom = (response: Response) => (response.headers.get('set-cookie') ?? '').split(';')[0]!

describe('the file driver across processes', () => {
  afterEach(() => vi.useRealTimers())

  test('in production, the file driver keeps its answer for a second: a down file written meanwhile is seen after it, and its removal too', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { base, get } = await setup()
    expect((await get('/')).status).toBe(200)
    // Another process (`oriel down`) writes the file.
    const other = new FileMaintenanceMode(join(base, 'storage/framework/down'))
    await other.activate({ status: 503 })
    expect((await get('/')).status).toBe(200)
    vi.setSystemTime(Date.now() + 1001)
    expect((await get('/')).status).toBe(503)
    await other.deactivate()
    expect((await get('/')).status).toBe(503)
    vi.setSystemTime(Date.now() + 1001)
    expect((await get('/')).status).toBe(200)
  })

  test('outside production every request reads the file', async () => {
    const { base, get } = await setup({ app: { env: 'local' } })
    expect((await get('/')).status).toBe(200)
    const other = new FileMaintenanceMode(join(base, 'storage/framework/down'))
    await other.activate({ status: 503 })
    expect((await get('/')).status).toBe(503)
    await other.deactivate()
    expect((await get('/')).status).toBe(200)
  })

  test('down and up on the same driver apply at once', async () => {
    const { get, mode } = await setup()
    expect((await get('/')).status).toBe(200)
    await mode().activate({ status: 503 })
    expect((await get('/')).status).toBe(503)
    await mode().deactivate()
    expect((await get('/')).status).toBe(200)
  })
})

describe('maintenance mode', () => {
  test("while down, a page answers 503 with the app's errors/503.tsx, or Oriel's page", async () => {
    const own = await setup({ views: { 'errors.503': '<h1>Back soon</h1>' } })
    await own.mode().activate({ status: 503 })
    const page = await own.get('/')
    expect([page.status, await page.text()]).toEqual([503, '<h1>Back soon</h1>'])
    const plain = await setup()
    await plain.mode().activate({ status: 503 })
    const oriel = await plain.get('/')
    expect(oriel.status).toBe(503)
    expect(await oriel.text()).toContain('Service Unavailable')
  })

  test('the health route still answers 200', async () => {
    const { get, mode } = await setup()
    await mode().activate({ status: 503 })
    const health = await get('/up')
    expect([health.status, await health.text()]).toEqual([200, 'healthy'])
  })

  test("/<secret> sets the bypass cookie and redirects to /; with it, pages answer; a wrong, expired or old-secret cookie doesn't pass", async () => {
    const { get, mode } = await setup()
    await mode().activate({ status: 503, secret: 'let-me-in' })
    const bypass = await get('/let-me-in')
    expect([bypass.status, bypass.headers.get('location')]).toEqual([302, 'http://localhost/'])
    const setCookie = bypass.headers.get('set-cookie') ?? ''
    expect(setCookie).toMatch(/^oriel_maintenance=/)
    expect(setCookie).toContain('Path=/')
    expect(setCookie).toContain('Max-Age=43200')
    const cookie = cookieFrom(bypass)
    expect((await get('/', { cookie })).status).toBe(200)

    const forged = (expiresAt: number, key: string) =>
      `oriel_maintenance=${encodeURIComponent(Buffer.from(JSON.stringify({ expires_at: expiresAt, mac: createHmac('sha256', key).update(String(expiresAt)).digest('hex') })).toString('base64'))}`
    const later = Math.floor(Date.now() / 1000) + 3600
    expect((await get('/', { cookie: forged(later, 'let-me-in') })).status).toBe(200)
    expect((await get('/', { cookie: forged(later, 'wrong') })).status).toBe(503)
    expect((await get('/', { cookie: forged(Math.floor(Date.now() / 1000) - 1, 'let-me-in') })).status).toBe(503)
    expect((await get('/', { cookie: 'oriel_maintenance=garbage' })).status).toBe(503)
    await mode().activate({ status: 503, secret: 'new-secret' })
    expect((await get('/', { cookie })).status).toBe(503)
  })

  test('status, retry and refresh reach the response', async () => {
    const { get, mode } = await setup()
    await mode().activate({ status: 507, retry: 60, refresh: 15 })
    const response = await get('/')
    expect([response.status, response.headers.get('retry-after'), response.headers.get('refresh')]).toEqual([507, '60', '15'])
  })

  test('redirect sends every other path there', async () => {
    const { get, mode } = await setup()
    await mode().activate({ status: 503, redirect: '/status' })
    const moved = await get('/')
    expect([moved.status, moved.headers.get('location')]).toEqual([302, 'http://localhost/status'])
    expect((await get('/status')).status).toBe(503)
  })

  test('a template is sent as the page', async () => {
    const { get, mode } = await setup()
    await mode().activate({ status: 503, template: '<p>Upgrading</p>', retry: 30 })
    const page = await get('/')
    expect([page.status, await page.text(), page.headers.get('content-type'), page.headers.get('retry-after')]).toEqual([
      503,
      '<p>Upgrading</p>',
      'text/html; charset=utf-8',
      '30',
    ])
  })

  test('except URIs pass', async () => {
    const { app, get, mode, kernel } = await setup()
    app.instance(MiddlewareCallbacks, [(m: unknown) => void (m as MiddlewareConfigurator).preventRequestsDuringMaintenance({ except: ['webhooks/*'] })])
    applyMiddlewareCallbacks(app, kernel)
    await mode().activate({ status: 503 })
    expect((await get('/webhooks/stripe')).status).toBe(200)
    expect((await get('/')).status).toBe(503)
  })

  test('the file driver writes, reads and removes storage/framework/down', async () => {
    const base = temp()
    const mode = new FileMaintenanceMode(join(base, 'storage/framework/down'))
    expect(await mode.active()).toBe(false)
    await mode.activate({ status: 503, secret: 's' })
    expect(JSON.parse(readFileSync(join(base, 'storage/framework/down'), 'utf8'))).toEqual({ status: 503, secret: 's' })
    expect([await mode.active(), await mode.data()]).toEqual([true, { status: 503, secret: 's' }])
    await mode.deactivate()
    expect(existsSync(join(base, 'storage/framework/down'))).toBe(false)
    expect(await mode.data()).toBeUndefined()
  })

  test('two apps on one cache store see the same state', async () => {
    const shared = temp()
    const cache = { default: 'file', stores: { file: { driver: 'file', path: shared } } }
    const settings = { maintenance: { driver: 'cache', store: 'file' } }
    const first = await setup({ app: settings, cache })
    const second = await setup({ app: settings, cache })
    await first.mode().activate({ status: 503 })
    expect((await second.get('/')).status).toBe(503)
    expect((await first.get('/')).status).toBe(503)
    await second.mode().deactivate()
    expect((await first.get('/')).status).toBe(200)
    expect((await second.get('/')).status).toBe(200)
  })

  test('another driver fails naming the two', async () => {
    const { mode } = await setup({ app: { maintenance: { driver: 'redis' } } })
    expect(() => mode()).toThrow('Unsupported maintenance mode driver [redis]: use "file" or "cache".')
  })

  test('isDownForMaintenance() follows the driver', async () => {
    const { app, mode } = await setup()
    expect(await app.isDownForMaintenance()).toBe(false)
    await mode().activate({ status: 503 })
    expect(await app.isDownForMaintenance()).toBe(true)
    expect(app.maintenanceMode()).toBe(mode())
    expect(await new Application(temp()).isDownForMaintenance()).toBe(false)
  })

  test("the base app's config/app.ts and .env.example name the driver and the store", () => {
    const templates = join(import.meta.dirname, '../../src/Oriel/CreateApp/templates/base')
    expect(readFileSync(join(templates, 'config/app.ts'), 'utf8')).toContain(
      "  maintenance: {\n    driver: env('APP_MAINTENANCE_DRIVER', 'file'),\n    store: env('APP_MAINTENANCE_STORE', 'database'),\n  },\n",
    )
    expect(readFileSync(join(templates, '.env.example'), 'utf8')).toContain('APP_URL=http://localhost:8000\n\nAPP_MAINTENANCE_DRIVER=file\n# APP_MAINTENANCE_STORE=database\n')
  })
})

describe('oriel down and oriel up', () => {
  async function cli(options: Parameters<typeof setup>[0] = {}) {
    const made = await setup(options)
    const output = new BufferedConsoleOutput()
    const kernel = new ConsoleKernel(made.app, { output, input: new QueuedConsoleInput() })
    registerMaintenanceCommands(kernel, made.app)
    const run = async (...argv: string[]) => {
      const before = output.combined.length
      const code = await kernel.handle(argv)
      return { code, text: output.combined.slice(before) }
    }
    return { ...made, run }
  }

  test('down activates with its options and says so; up deactivates and says so', async () => {
    const { run, mode, get } = await cli()
    expect(await run('down', '--redirect=status/', '--retry=60', '--refresh=15', '--status=507')).toEqual({
      code: 0,
      text: 'Application is now in maintenance mode.\n',
    })
    expect(await mode().data()).toEqual({ status: 507, redirect: '/status', retry: 60, refresh: 15 })
    expect((await get('/')).status).toBe(302)
    expect(await run('up')).toEqual({ code: 0, text: 'Application is now live.\n' })
    expect(await mode().active()).toBe(false)
    expect((await get('/')).status).toBe(200)
  })

  test('down when already down says so, unless it gets a secret', async () => {
    const { run, mode } = await cli()
    await run('down')
    expect(await run('down', '--retry=5')).toEqual({ code: 0, text: 'Application is already down.\n' })
    expect(await mode().data()).toEqual({ status: 503 })
    expect((await run('down', '--secret=open-sesame')).text).toBe(
      'Application is now in maintenance mode.\nYou may bypass maintenance mode via [http://localhost/open-sesame].\n',
    )
    expect(await mode().data()).toEqual({ status: 503, secret: 'open-sesame' })
  })

  test('--with-secret prints a bypass URL whose path works', async () => {
    const { run, get } = await cli()
    const { text } = await run('down', '--with-secret')
    const secret = /\[http:\/\/localhost\/([A-Za-z0-9]{16})\]/.exec(text)?.[1]
    expect(secret).toBeDefined()
    const bypass = await get(`/${secret}`)
    expect(bypass.status).toBe(302)
    expect((await get('/', { cookie: cookieFrom(bypass) })).status).toBe(200)
  })

  test('--render serves the rendered view while down', async () => {
    const { run, get } = await cli({ views: { 'errors.503': '<h1>Down for an upgrade</h1>' } })
    expect((await run('down', '--render=errors.503')).code).toBe(0)
    const page = await get('/')
    expect([page.status, await page.text()]).toEqual([503, '<h1>Down for an upgrade</h1>'])
  })

  test("a --status, --retry or --refresh that isn't a number fails with exit 1", async () => {
    const { run, mode } = await cli()
    for (const option of ['--status=abc', '--retry=soon', '--refresh=-5']) {
      const name = option.slice(2, option.indexOf('='))
      expect(await run('down', option)).toEqual({ code: 1, text: `The --${name} option must be a number.\n` })
    }
    expect(await mode().active()).toBe(false)
  })

  test('up when up says so', async () => {
    const { run } = await cli()
    expect(await run('up')).toEqual({ code: 0, text: 'Application is already up.\n' })
  })
})

test('the bypass cookie is Secure on an https request, and not on http', async () => {
  const { app, mode } = await setup()
  await mode().activate({ status: 503, secret: 'let-me-in' })
  expect((await app.handle(new Request('https://localhost/let-me-in'))).headers.get('set-cookie')).toMatch(/; Secure(;|$)/)
  expect((await app.handle(new Request('http://localhost/let-me-in'))).headers.get('set-cookie')).not.toContain('Secure')
})
