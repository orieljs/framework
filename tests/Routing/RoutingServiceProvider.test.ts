import { ConfigRepository, Router, RoutingPaths, UrlGenerator, type RoutingPaths as Paths } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import { PipelineServiceProvider } from '@orieljs/pipeline'
import {
  BaseRouter,
  BaseUrlGenerator,
  NotFoundHttpError,
  Route,
  RoutingServiceProvider,
  type RouteDefinition,
} from '@orieljs/routing'
import { ServiceProvider } from '@orieljs/support'
import { afterEach, describe, expect, test } from 'vitest'
import { send } from './support'
import { makeTempApp, removeTempApps } from './tempApp'

afterEach(() => {
  removeTempApps()
  Container.setInstance(undefined)
})

const WEB = `import { Route } from '@orieljs/routing'

Route.get('/', () => 'home').name('home')
Route.prefix('admin').name('admin.').group(() => {
  Route.get('/dashboard', () => 'dashboard').name('dashboard')
})
`

const API = `import { Route } from '@orieljs/routing'

Route.get('/user', () => ({ id: 1 })).name('api.user')
`

async function makeApp(base: string, paths?: Partial<Paths>): Promise<{ app: Application; router: BaseRouter }> {
  const app = new Application(base)
  app.instance(ConfigRepository, new Repository({ app: { url: 'http://app.test' } }))
  if (paths !== undefined) app.instance(RoutingPaths, { apiPrefix: 'api', ...paths })
  await app.register(PipelineServiceProvider)
  await app.register(RoutingServiceProvider)
  await app.boot()
  return { app, router: app.make(Router) as BaseRouter }
}

const summary = (routes: readonly RouteDefinition[]) =>
  routes.map((route) => `${route.methods.join('|')} ${route.uri} ${route.getName() ?? '-'} [${route.gatherMiddleware().join(',')}]`)

describe('bindings', () => {
  test('Router and UrlGenerator are singletons, and the generator uses the bound router', async () => {
    const { app, router } = await makeApp('/tmp/oriel-routing-provider')
    expect(router).toBeInstanceOf(BaseRouter)
    expect(app.make(Router)).toBe(router)
    const url = app.make(UrlGenerator)
    expect(url).toBeInstanceOf(BaseUrlGenerator)
    expect(app.make(UrlGenerator)).toBe(url)
    router.get('/posts/{post}', () => 'x').name('posts.show')
    expect(url.route('posts.show', 3)).toBe('http://app.test/posts/3')
  })

  test('the Route facade registers on the current application', async () => {
    const { router } = await makeApp('/tmp/oriel-routing-provider')
    Route.get('/facade', () => 'x').name('facade')
    expect(router.has('facade')).toBe(true)
  })

  test('without RoutingPaths no route is registered', async () => {
    const { router } = await makeApp('/tmp/oriel-routing-provider')
    expect(router.getRoutes()).toEqual([])
  })
})

describe('route files', () => {
  test('the health URI first, then web routes in the web group, then api routes under the prefix in the api group', async () => {
    const base = makeTempApp({ 'routes/web.ts': WEB, 'routes/api.ts': API })
    const { router } = await makeApp(base, {
      web: `${base}/routes/web.ts`,
      api: `${base}/routes/api.ts`,
      health: '/up',
    })
    expect(summary(router.getRoutes())).toEqual([
      'GET|HEAD up - []',
      'GET|HEAD / home [web]',
      'GET|HEAD admin/dashboard admin.dashboard [web]',
      'GET|HEAD api/user api.user [api]',
    ])
    router.get('/after-boot', () => 'x')
    expect(router.getRoutes().at(-1)!.gatherMiddleware()).toEqual([])
  })

  test('the api prefix comes from withRouting({ apiPrefix })', async () => {
    const base = makeTempApp({ 'routes/api.ts': API })
    const { router } = await makeApp(base, { api: `${base}/routes/api.ts`, apiPrefix: 'v1' })
    expect(router.getRoutes().map((route) => route.uri)).toEqual(['v1/user'])
  })

  test('routes from the files are dispatched, and the health route answers 200', async () => {
    const base = makeTempApp({ 'routes/web.ts': WEB })
    const { app, router } = await makeApp(base, { web: `${base}/routes/web.ts`, health: '/up' })
    expect(await (await send(app, router, 'GET', '/admin/dashboard')).text()).toBe('dashboard')
    const health = await send(app, router, 'GET', '/up')
    expect([health.status, health.headers.get('content-type')]).toEqual([200, 'text/html; charset=utf-8'])
    expect(await health.text()).toContain('Application up')
  })

  test('every application loads the files again (a fresh app per test gets its routes)', async () => {
    const base = makeTempApp({ 'routes/web.ts': WEB })
    const first = await makeApp(base, { web: `${base}/routes/web.ts` })
    const second = await makeApp(base, { web: `${base}/routes/web.ts` })
    expect(first.router.getRoutes()).toHaveLength(2)
    expect(second.router.getRoutes()).toHaveLength(2)
    expect(second.router).not.toBe(first.router)
  })

  test('a default-exported function receives the router, and may be async', async () => {
    const base = makeTempApp({
      'routes/web.ts': `import type { Router } from '@orieljs/contracts'

export default async (router: Router) => {
  await Promise.resolve()
  router.get('/from-callback', () => 'x').name('callback')
}
`,
    })
    const { router } = await makeApp(base, { web: `${base}/routes/web.ts` })
    expect(summary(router.getRoutes())).toEqual(['GET|HEAD from-callback callback [web]'])
  })

  test('a route file that throws stops the boot', async () => {
    const base = makeTempApp({ 'routes/web.ts': `throw new Error('broken routes')\n` })
    await expect(makeApp(base, { web: `${base}/routes/web.ts` })).rejects.toThrow('broken routes')
  })

  test('the files load after every provider has booted, so boot-time Route.pattern() and routes are in place', async () => {
    const base = makeTempApp({
      'routes/web.ts': `import { Route } from '@orieljs/routing'

Route.get('/x/{id}', (id: string) => id).name('x')
`,
    })
    class AppServiceProvider extends ServiceProvider {
      override boot(): void {
        Route.pattern('id', '[0-9]+')
        Route.get('/from-provider', () => 'p').name('provider')
      }
    }
    const app = new Application(base)
    app.instance(ConfigRepository, new Repository({ app: { url: 'http://app.test' } }))
    app.instance(RoutingPaths, { apiPrefix: 'api', web: `${base}/routes/web.ts` })
    await app.register(PipelineServiceProvider)
    await app.register(RoutingServiceProvider)
    await app.register(AppServiceProvider)
    await app.boot()
    const router = app.make(Router) as BaseRouter
    expect(router.getRoutes().map((route) => route.getName())).toEqual(['provider', 'x'])
    expect(await (await send(app, router, 'GET', '/x/12')).text()).toBe('12')
    await expect(send(app, router, 'GET', '/x/ab')).rejects.toBeInstanceOf(NotFoundHttpError)
  })
})
