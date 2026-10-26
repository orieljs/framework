import { join } from 'node:path'
import { ConfigRepository, ExceptionCallbacks, MiddlewareCallbacks, RoutingPaths } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Application, RenameClasses } from '@orieljs/foundation'
import { afterEach, expect, test } from 'vitest'
import { AppServiceProvider } from '../fixtures/app/app/Providers/AppServiceProvider'

const basePath = join(import.meta.dirname, '../fixtures/app')
afterEach(() => {
  Container.setInstance(undefined)
  for (const k of ['APP_NAME', 'APP_ENV', 'APP_DEBUG', 'APP_KEY', 'DB_CONNECTION']) delete process.env[k]
})

const middleware = () => {}
const exceptions = () => {}
const create = () =>
  Application.configure({ basePath })
    .withProviders([AppServiceProvider])
    .withRouting({ web: 'routes/web.ts', console: 'routes/console.ts', health: '/up' })
    .withMiddleware(middleware)
    .withExceptions(exceptions)
    .create()

test('create() loads env and config, and registers providers without booting', async () => {
  const app = await create()
  expect(app.make(ConfigRepository).get('app.name')).toBe('Oriel Fixture #1')
  expect(app.environment()).toBe('testing')
  expect(app.runningUnitTests()).toBe(true)
  expect(app.getProviders()).toHaveLength(1)
  expect(app.isBooted()).toBe(false)
})

test('routing paths are absolute; health stays a URI; apiPrefix defaults to api', async () => {
  const app = await create()
  expect(app.make(RoutingPaths)).toEqual({
    web: join(basePath, 'routes/web.ts'),
    console: join(basePath, 'routes/console.ts'),
    health: '/up',
    apiPrefix: 'api',
  })
})

test('middleware and exception callbacks are collected for Wave 1', async () => {
  const app = await create()
  // First, Foundation's own: it puts RenameClasses (a scrambled build's class names) outermost.
  const [rename, ...callbacks] = app.make(MiddlewareCallbacks)
  expect(callbacks).toEqual([middleware])
  const prepended: unknown[] = []
  rename!({ prepend: (...classes: unknown[]) => prepended.push(...classes) })
  expect(prepended).toEqual([RenameClasses])
  expect(app.make(ExceptionCallbacks)).toEqual([exceptions])
})

test('handle() serves closure routes: html, json, 204, 404', async () => {
  const app = await create()
  const home = await app.handle(new Request('http://localhost/'))
  expect(home.status).toBe(200)
  expect(home.headers.get('content-type')).toBe('text/html; charset=utf-8')
  expect(await home.text()).toBe('Welcome to Oriel Fixture #1')
  expect(app.isBooted()).toBe(true)

  expect(await (await app.handle(new Request('http://localhost/json'))).json()).toEqual({ ok: true })
  expect((await app.handle(new Request('http://localhost/empty', { method: 'POST' }))).status).toBe(204)
  expect((await app.handle(new Request('http://localhost/nope'))).status).toBe(404)
})

test('each request gets its own scope, even when they overlap', async () => {
  const app = await create()
  const asScopeResult = (response: Response) => response.json() as Promise<{ same: boolean; id: number }>
  const [a, b] = await Promise.all([
    app.handle(new Request('http://localhost/scope')).then(asScopeResult),
    app.handle(new Request('http://localhost/scope')).then(asScopeResult),
  ])
  expect(a.same).toBe(true)
  expect(b.same).toBe(true)
  expect(a.id).not.toBe(b.id)
})
