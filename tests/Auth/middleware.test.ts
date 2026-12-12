import { HttpResponse } from '@orieljs/support'
import {
  AuthFactory,
  ConfigRepository,
  HttpRequest,
  Redirector,
  Session,
  UrlGenerator,
  type Guard,
  type Next,
} from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Authenticate, AuthenticationError, AuthorizationError, EnsureEmailIsVerified, RedirectIfAuthenticated, RequirePassword } from '@orieljs/auth'
import { describe, expect, test } from 'vitest'
import { fakeRequest, type FakeRequestOptions } from '../Cookie/support'
import { redirectTo } from '../../src/Oriel/Auth/middleware/redirect'

/** A fake AuthFactory: `users` maps guard names to their user (undefined = guest); records shouldUse(). */
function setup(
  users: Record<string, object | undefined>,
  options: { http?: Record<string, unknown>; auth?: Record<string, unknown>; routes?: string[]; redirector?: boolean; session?: Record<string, unknown> } = {},
) {
  const used: string[] = []
  const root = new Container()
  const guard = (name = 'web') => ({ check: async () => users[name] !== undefined, user: async () => users[name] }) as unknown as Guard
  root.instance(AuthFactory, { guard, shouldUse: (name: string) => void used.push(name) } as unknown as AuthFactory)
  root.instance(ConfigRepository, new Repository({ http: options.http ?? {}, auth: options.auth ?? {} }))
  const session = options.session ?? {}
  root.instance(Session, { get: (key: string, fallback?: unknown) => (key in session ? session[key] : fallback) } as unknown as Session)
  const routes = options.routes ?? []
  root.instance(UrlGenerator, { hasRoute: (n: string) => routes.includes(n), route: (n: string) => `http://app.test/${n}` } as unknown as UrlGenerator)
  const guestCalls: string[] = []
  if (options.redirector === true) {
    root.instance(Redirector, {
      guest: (path: string) => (guestCalls.push(path), { toResponse: () => new HttpResponse(null, { status: 302, headers: { Location: path } }) }),
      to: (path: string) => ({ toResponse: () => new HttpResponse(null, { status: 302, headers: { Location: path } }) }),
    } as unknown as Redirector)
  }
  const run = (middleware: new () => { handle(r: HttpRequest, n: Next, ...p: string[]): Promise<HttpResponse | Response> }, request: FakeRequestOptions, ...parameters: string[]) => {
    const scope = root.createScope()
    const req = fakeRequest(request)
    scope.instance(HttpRequest, req)
    return scope.run(() => scope.make(middleware).handle(req, async () => new HttpResponse('next'), ...parameters))
  }
  return { run, used, guestCalls }
}

describe('Authenticate (auth)', () => {
  test('a signed-in user passes; the passing guard becomes the default', async () => {
    const { run, used } = setup({ web: undefined, token: { id: 1 } })
    expect(await (await run(Authenticate, {}, 'web', 'token')).text()).toBe('next')
    expect(used).toEqual(['token'])
    const plain = setup({ web: { id: 1 } })
    expect(await (await plain.run(Authenticate, {})).text()).toBe('next')
    expect(plain.used).toEqual([])
  })

  test('guests get an AuthenticationError with the guards and the redirect from http.redirect_guests_to', async () => {
    const { run } = setup({}, { http: { redirect_guests_to: '/signin' } })
    const error = await run(Authenticate, {}, 'web', 'token').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(AuthenticationError)
    expect(error).toMatchObject({ kind: 'Authentication', status: 401, message: 'Unauthenticated.', guards: ['web', 'token'], redirectTo: '/signin' })
    const json = await run(Authenticate, { json: true }).catch((e: unknown) => e)
    expect((json as AuthenticationError).redirectTo).toBeUndefined()
  })

  test('http.redirect_guests_to may be a function of the request; unset leaves the fallback to Http', async () => {
    const fn = setup({}, { http: { redirect_guests_to: (r: HttpRequest) => `/login?from=${r.path()}` } })
    await expect(fn.run(Authenticate, { url: 'http://app.test/admin' })).rejects.toMatchObject({ redirectTo: '/login?from=admin' })
    await expect(setup({}).run(Authenticate, {})).rejects.toMatchObject({ redirectTo: undefined })
  })
})

describe('RedirectIfAuthenticated (guest)', () => {
  test('guests pass through', async () => {
    expect(await (await setup({}).run(RedirectIfAuthenticated, {})).text()).toBe('next')
  })

  test('signed-in users go to http.redirect_users_to, then route(dashboard), then route(home), then /', async () => {
    const location = async (options: Parameters<typeof setup>[1], ...guards: string[]) =>
      (await setup({ web: { id: 1 }, admin: { id: 2 } }, options).run(RedirectIfAuthenticated, {}, ...guards)).headers.get('location')
    expect(await location({ http: { redirect_users_to: '/app' } })).toBe('/app')
    expect(await location({ routes: ['dashboard', 'home'] })).toBe('http://app.test/dashboard')
    expect(await location({ routes: ['home'] })).toBe('http://app.test/home')
    expect(await location({})).toBe('/')
    expect(await location({ redirector: true }, 'admin')).toBe('/')
  })
})

describe('EnsureEmailIsVerified (verified)', () => {
  const unverified = { hasVerifiedEmail: () => false }
  const verified = { hasVerifiedEmail: () => true }

  test('verified users (and users without MustVerifyEmail) pass', async () => {
    expect(await (await setup({ web: verified }).run(EnsureEmailIsVerified, {})).text()).toBe('next')
    expect(await (await setup({ web: { id: 1 } }).run(EnsureEmailIsVerified, {})).text()).toBe('next')
  })

  test('unverified JSON requests get 403; others are redirected (remembering the intended URL) to the notice', async () => {
    await expect(setup({ web: unverified }).run(EnsureEmailIsVerified, { json: true })).rejects.toMatchObject({
      status: 403,
      message: 'Your email address is not verified.',
    })
    await expect(setup({ web: unverified }).run(EnsureEmailIsVerified, { json: true })).rejects.toBeInstanceOf(AuthorizationError)
    const withRoute = setup({ web: unverified }, { routes: ['verification.notice'], redirector: true })
    const response = await withRoute.run(EnsureEmailIsVerified, {})
    expect(response.headers.get('location')).toBe('http://app.test/verification.notice')
    expect(withRoute.guestCalls).toEqual(['http://app.test/verification.notice'])
    expect((await setup({}).run(EnsureEmailIsVerified, {})).headers.get('location')).toBe('/email/verify')
    expect((await setup({ web: unverified }, { routes: ['custom'] }).run(EnsureEmailIsVerified, {}, 'custom')).headers.get('location')).toBe(
      'http://app.test/custom',
    )
  })
})

describe('RequirePassword (password.confirm)', () => {
  const now = () => Math.floor(Date.now() / 1000)

  test('a confirmation within auth.password_timeout passes', async () => {
    const response = await setup({ web: { id: 1 } }, { session: { 'auth.password_confirmed_at': now() - 60 } }).run(RequirePassword, {})
    expect(await response.text()).toBe('next')
  })

  test('no confirmation, or one older than the timeout, redirects to the password.confirm route and remembers the page', async () => {
    for (const session of [{}, { 'auth.password_confirmed_at': now() - 10_801 }]) {
      const app = setup({ web: { id: 1 } }, { session, routes: ['password.confirm'], redirector: true })
      const response = await app.run(RequirePassword, { url: 'http://app.test/settings/two-factor' })
      expect(response.headers.get('location')).toBe('http://app.test/password.confirm')
      expect(app.guestCalls).toEqual(['http://app.test/password.confirm'])
    }
  })

  test('a JSON request gets 423 with "Password confirmation required."', async () => {
    const response = await setup({ web: { id: 1 } }).run(RequirePassword, { json: true })
    expect([response.status, await response.json()]).toEqual([423, { message: 'Password confirmation required.' }])
  })

  test('password.confirm:<route>,<seconds> takes another route and timeout', async () => {
    const session = { 'auth.password_confirmed_at': now() - 120 }
    const app = setup({ web: { id: 1 } }, { session, routes: ['custom.confirm'], redirector: true })
    expect((await app.run(RequirePassword, {}, 'custom.confirm', '60')).headers.get('location')).toBe('http://app.test/custom.confirm')
    expect(await (await setup({ web: { id: 1 } }, { session }).run(RequirePassword, {}, '', '600')).text()).toBe('next')
    expect(await (await setup({ web: { id: 1 } }, { session, auth: { password_timeout: 600 } }).run(RequirePassword, {})).text()).toBe('next')
  })

  test('with no password.confirm route it goes to /confirm-password', async () => {
    expect((await setup({ web: { id: 1 } }).run(RequirePassword, {})).headers.get('location')).toBe('/confirm-password')
  })
})

describe('answers made as HttpResponse', () => {
  test("RequirePassword's 423 for JSON is an HttpResponse with a JSON type", async () => {
    const response = await setup({ web: { id: 1 } }).run(RequirePassword, { json: true })
    expect(response).toBeInstanceOf(HttpResponse)
    expect(response.headers.get('content-type')).toMatch(/^application\/json/)
  })

  test('without a Redirector, a redirect is a bare 302 HttpResponse', async () => {
    const container = new Container()
    const response = await redirectTo(container, fakeRequest({}), 'http://app.test/login')
    expect(response).toBeInstanceOf(HttpResponse)
    expect([response.status, response.headers.get('location')]).toEqual([302, 'http://app.test/login'])
  })
})
