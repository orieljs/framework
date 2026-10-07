import { ConfigRepository, Router, RoutingPaths, type RoutingPaths as Paths } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import { PipelineServiceProvider } from '@orieljs/pipeline'
import { BaseRouter, RoutingServiceProvider, type RouteDefinition } from '@orieljs/routing'
import { afterEach, describe, expect, test } from 'vitest'
import { makeTempApp, removeTempApps } from './tempApp'

afterEach(() => {
  removeTempApps()
  Container.setInstance(undefined)
})

const file = (uri: string, name: string) => `import { Route } from '@orieljs/routing'

Route.get('${uri}', () => '${name}').name('${name}')
`

async function makeApp(base: string, paths: Partial<Paths>): Promise<BaseRouter> {
  const app = new Application(base)
  app.instance(ConfigRepository, new Repository({ app: { url: 'http://app.test' } }))
  app.instance(RoutingPaths, { apiPrefix: 'api', ...paths })
  await app.register(PipelineServiceProvider)
  await app.register(RoutingServiceProvider)
  await app.boot()
  return app.make(Router) as BaseRouter
}

const summary = (routes: readonly RouteDefinition[]) =>
  routes.map((route) => `${route.uri} ${route.getName() ?? '-'} [${route.gatherMiddleware().join(',')}]`)

describe('several route files per group (withRouting({ web: [...] }))', () => {
  test('web files load in order in the web group; api files under the prefix in the api group', async () => {
    const base = makeTempApp({
      'routes/web.ts': file('/', 'home'),
      'routes/settings.ts': file('/settings/profile', 'profile.edit'),
      'routes/auth.ts': file('/login', 'login'),
      'routes/api.ts': file('/user', 'user'),
      'routes/api-tokens.ts': file('/tokens', 'tokens'),
    })
    const router = await makeApp(base, {
      web: [`${base}/routes/web.ts`, `${base}/routes/settings.ts`, `${base}/routes/auth.ts`],
      api: [`${base}/routes/api.ts`, `${base}/routes/api-tokens.ts`],
    })
    expect(summary(router.getRoutes())).toEqual([
      '/ home [web]',
      'settings/profile profile.edit [web]',
      'login login [web]',
      'api/user user [api]',
      'api/tokens tokens [api]',
    ])
  })

  test('every application registers every file again (a nested import would only register on the first one)', async () => {
    const base = makeTempApp({ 'routes/web.ts': file('/', 'home'), 'routes/auth.ts': file('/login', 'login') })
    const paths = { web: [`${base}/routes/web.ts`, `${base}/routes/auth.ts`] }
    const first = await makeApp(base, paths)
    const second = await makeApp(base, paths)
    expect(second.getRoutes().map((route) => route.getName())).toEqual(['home', 'login'])
    expect(second).not.toBe(first)
  })

  test('a single string still works', async () => {
    const base = makeTempApp({ 'routes/web.ts': file('/', 'home') })
    expect(summary((await makeApp(base, { web: `${base}/routes/web.ts` })).getRoutes())).toEqual(['/ home [web]'])
  })
})

describe('middleware() takes arrays (Route.middleware([\'auth\', \'verified\']))', () => {
  test('on a route, a group and the router, flattened one level and mixed with varargs', async () => {
    const router = new BaseRouter(new Container())
    router.get('/a', () => 'a').middleware(['auth', 'verified'], 'throttle:6,1')
    await router.middleware(['auth']).group(() => {
      router.get('/b', () => 'b').middleware('signed')
    })
    router.middleware(['guest', 'throttle:6,1']).post('/c', () => 'c')
    expect(router.getRoutes().map((route) => route.gatherMiddleware())).toEqual([
      ['auth', 'verified', 'throttle:6,1'],
      ['auth', 'signed'],
      ['guest', 'throttle:6,1'],
    ])
  })
})
