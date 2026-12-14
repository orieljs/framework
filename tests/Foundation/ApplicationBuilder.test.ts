import { join } from 'node:path'
import {
  ClassNames,
  ConfigRepository,
  ExceptionCallbacks,
  HttpKernel,
  MiddlewareCallbacks,
  RoutingPaths,
  type HttpRequest,
  type Middleware,
  type MiddlewareConfigurator,
  type Next,
} from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Application, RenameClasses } from '@orieljs/foundation'
import {
  ConvertEmptyStringsToNull,
  HandleCors,
  HttpServiceProvider,
  PreventRequestsDuringMaintenance,
  TrimStrings,
  TrustHosts,
  type Kernel,
} from '@orieljs/http'
import { PipelineServiceProvider } from '@orieljs/pipeline'
import { RoutingServiceProvider } from '@orieljs/routing'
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

test('middleware and exception callbacks are collected for Http and the exception handler', async () => {
  const app = await create()
  // First, Foundation's own: it puts RenameClasses (a scrambled build's class names) outermost.
  const [rename, ...rest] = app.make(MiddlewareCallbacks)
  expect(rest.slice(0, -1)).toEqual([middleware])
  const prepended: unknown[] = []
  rename!({ prepend: (...classes: unknown[]) => prepended.push(...classes) })
  expect(prepended).toEqual([RenameClasses])
  // Last, Foundation's again: RenameClasses back in front of whatever the app prepended.
  const calls: string[] = []
  const fake = {
    getGlobalMiddleware: () => [Gate, RenameClasses],
    remove: (...classes: unknown[]) => (calls.push(`remove:${classes.map((c) => (c as { name: string }).name).join()}`), fake),
    prepend: (...classes: unknown[]) => (calls.push(`prepend:${classes.map((c) => (c as { name: string }).name).join()}`), fake),
  }
  rest.at(-1)!(fake)
  expect(calls).toEqual(['remove:RenameClasses', 'prepend:RenameClasses'])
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

class Gate implements Middleware {
  async handle(request: HttpRequest, next: Next) {
    if (request.path() !== 'gated') return next(request)
    return new Response('<a class="btn">Subscribe</a>', { headers: { 'content-type': 'text/html; charset=utf-8' } })
  }
}
const httpApp = async (callback: (m: MiddlewareConfigurator) => void) => {
  const app = await Application.configure({ basePath })
    .withProviders([PipelineServiceProvider, RoutingServiceProvider, HttpServiceProvider])
    .withMiddleware(callback)
    .create()
  app.instance(ClassNames, { active: true, html: (html: string) => html.replaceAll('btn', 'a1') })
  await app.boot()
  return { app, list: () => (app.make(HttpKernel) as Kernel).getGlobalMiddleware() }
}
const FRAMEWORK = [HandleCors, PreventRequestsDuringMaintenance, TrimStrings, ConvertEmptyStringsToNull]

test('RenameClasses stays outermost whatever the app prepends, and renames the page a prepended middleware answers', async () => {
  const { app, list } = await httpApp((m) => m.prepend(Gate))
  expect(list()).toEqual([RenameClasses, Gate, ...FRAMEWORK])
  expect(await (await app.handle(new Request('http://localhost/gated'))).text()).toBe('<a class="a1">Subscribe</a>')
})

// Guards (Review Focus 5).
test('m.remove(RenameClasses) still takes it out', async () => {
  expect((await httpApp((m) => m.prepend(Gate).remove(RenameClasses))).list()).toEqual([Gate, ...FRAMEWORK])
})

test('trustHosts() lands after the prepends, with RenameClasses first', async () => {
  expect((await httpApp((m) => m.prepend(Gate).trustHosts())).list()).toEqual([RenameClasses, Gate, TrustHosts, ...FRAMEWORK])
})
