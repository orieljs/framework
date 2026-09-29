import { ConfigRepository, CookieJar as CookieJarToken, HttpRequest, Router, type MiddlewareReference } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { AddQueuedCookiesToResponse, Cookie, CookieJar, CookieServiceProvider, EncryptCookies, cookie } from '@orieljs/cookie'
import { Application } from '@orieljs/foundation'
import { afterEach, expect, test } from 'vitest'
import { fakeRequest } from './support'

afterEach(() => Container.setInstance(undefined))

/** Only what the providers use from the Router contract (PC2). */
function fakeRouter() {
  const groups: Record<string, MiddlewareReference[]> = { web: [], api: [] }
  const router = {
    pushMiddlewareToGroup(group: string, middleware: MiddlewareReference) {
      groups[group] ??= []
      if (!groups[group].includes(middleware)) groups[group].push(middleware)
      return router
    },
  }
  return { router: router as unknown as Router, groups }
}

async function boot(config: Record<string, unknown> = {}, router?: Router) {
  const app = new Application('/tmp/oriel-cookie-test')
  app.instance(ConfigRepository, new Repository(config))
  if (router !== undefined) app.instance(Router, router)
  await app.register(CookieServiceProvider)
  await app.boot()
  return app
}

test('binds a scoped CookieJar whose defaults come from the session config', async () => {
  const app = await boot({ session: { path: '/app', domain: 'example.com', secure: true, same_site: 'strict' } })
  const scope = app.createScope()
  const jar = scope.make(CookieJarToken)
  expect(jar).toBeInstanceOf(CookieJar)
  expect(scope.make(CookieJarToken)).toBe(jar)
  expect(app.createScope().make(CookieJarToken)).not.toBe(jar)
  expect(jar.make('a', 'b')).toMatchObject({ path: '/app', domain: 'example.com', secure: true, sameSite: 'strict' })
  expect(() => app.make(CookieJarToken)).toThrow(/outside a scope/)
})

test('without session config the jar uses Laravel\'s defaults', async () => {
  const app = await boot()
  expect(app.createScope().make(CookieJarToken).make('a', 'b')).toEqual({
    name: 'a', value: 'b', minutes: 0, path: '/', secure: false, httpOnly: true, sameSite: 'lax',
  })
})

test('with session.secure left null/undefined, the jar defaults to Secure on an HTTPS request', async () => {
  const app = await boot()
  const httpsScope = app.createScope()
  httpsScope.instance(HttpRequest, fakeRequest({ url: 'https://example.com/' }))
  expect(httpsScope.make(CookieJarToken).make('a', 'b')).toMatchObject({ secure: true })

  const httpScope = app.createScope()
  httpScope.instance(HttpRequest, fakeRequest({ url: 'http://example.com/' }))
  expect(httpScope.make(CookieJarToken).make('a', 'b')).toMatchObject({ secure: false })
})

test('an explicit session.secure wins over the request scheme', async () => {
  const forcedOff = await boot({ session: { secure: false } })
  const scope = forcedOff.createScope()
  scope.instance(HttpRequest, fakeRequest({ url: 'https://example.com/' }))
  expect(scope.make(CookieJarToken).make('a', 'b')).toMatchObject({ secure: false })
})

test('boot() pushes EncryptCookies then AddQueuedCookiesToResponse into the web group', async () => {
  const { router, groups } = fakeRouter()
  await boot({}, router)
  expect(groups.web).toEqual([EncryptCookies, AddQueuedCookiesToResponse])
  expect(groups.api).toEqual([])
  await expect(boot()).resolves.toBeInstanceOf(Application)
})

test('the Cookie facade and cookie() helper work inside a request scope', async () => {
  const app = await boot()
  const scope = app.createScope()
  scope.instance(HttpRequest, fakeRequest({ headers: { cookie: 'theme=dark' } }))
  scope.run(() => {
    Cookie.queue(cookie('a', '1', 5))
    expect(cookie().queued().map((c) => [c.name, c.value, c.minutes])).toEqual([['a', '1', 5]])
    expect(Cookie.get('theme')).toBe('dark')
    expect(Cookie.get('missing', 'none')).toBe('none')
    expect(Cookie.has('theme')).toBe(true)
  })
})
