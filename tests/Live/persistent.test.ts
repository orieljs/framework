import { ConfigRepository, CurrentRoute, Router } from '@orieljs/framework/contracts'
import type { HttpRequest, Next } from '@orieljs/framework/contracts'
import { LiveError, PERSISTENT_MIDDLEWARE, persistentMiddleware, type PersistentMiddleware } from '@orieljs/live'
import { BaseRouter, orderForBindings, resolveMiddleware } from '@orieljs/routing'
import { beforeEach, describe, expect, test } from 'vitest'
import { persistentPass, throughMiddleware } from '../../src/Oriel/Live/persistent'
import { Account, Reveal, testUser, withoutUserTable } from './support/accounts'
import { LiveTest, postUpdate, snapshotOf, snapshotsOf } from './support/LiveTest'

const t = LiveTest.boot()

beforeEach(() => {
  Account.calls = []
  withoutUserTable(t.app)
  const router = t.app.make(Router)
  router.get('/account', Account).middleware('auth')
  router.get('/dashboard', Account).middleware('auth', 'verified')
  router.get('/sign-in', Account).middleware('guest')
  router.get('/open', Account)
  router.get('/reveal', Reveal).middleware('auth')
  router.get('/secure', Account).middleware('auth', 'password.confirm')
})

/** The snapshot of the page's component, as the browser holds it. */
async function page(uri: string) {
  const response = await t.get(uri)
  response.assertOk()
  return snapshotOf(response.content)
}

describe("an update re-applies its page route's auth middleware", () => {
  test('actions see the signed-in user, as the page did', async () => {
    t.actingAs(testUser('Ann'))
    const snapshot = await page('/account')
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'save' }] })).assertOk()
    expect(Account.calls).toEqual(['save:Ann'])
  })

  test("a signed-out tab's snapshot gets a 401 and its action never runs", async () => {
    t.actingAs(testUser())
    const snapshot = await page('/account')
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'logout' }] })).assertOk()
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'save' }] })).assertStatus(401)
    expect(Account.calls).toEqual([])
  })

  test('verified: a user who is no longer verified gets a 403', async () => {
    const user = testUser()
    t.actingAs(user)
    const snapshot = await page('/dashboard')
    user.verified = false
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'save' }] })).assertStatus(403)
    expect(Account.calls).toEqual([])
  })

  test('guest: a guest page updated after signing in redirects, like the page itself', async () => {
    const snapshot = await page('/sign-in')
    t.actingAs(testUser())
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'save' }] })).assertRedirect('/')
    expect(Account.calls).toEqual([])
  })

  test('password.confirm: an update past the timeout gets a 423 and its action never runs', async () => {
    const now = Math.floor(Date.now() / 1000)
    t.actingAs(testUser('Ann'))
    t.withSession({ 'auth.password_confirmed_at': now - 60 })
    const snapshot = await page('/secure')
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'save' }] })).assertOk()
    t.withSession({ 'auth.password_confirmed_at': now - 10_801 })
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'save' }] })).assertStatus(423)
    expect(Account.calls).toEqual(['save:Ann'])
  })

  test('a page without auth middleware updates for guests', async () => {
    const snapshot = await page('/open')
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'save' }] })).assertOk()
    expect(Account.calls).toEqual(['save:guest'])
  })

  test('live.persistent_middleware: [] turns it off', async () => {
    t.app.make(ConfigRepository).set('live.persistent_middleware', [])
    t.actingAs(testUser())
    const snapshot = await page('/account')
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'logout' }] })).assertOk()
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'save' }] })).assertOk()
    expect(Account.calls).toEqual(['save:guest'])
  })

  test('a middleware that touches the Response from next() still lets the update run', async () => {
    class Stamp {
      async handle(request: HttpRequest, next: Next) {
        const response = await next(request)
        response.headers.set('X-Stamped', 'yes')
        return response
      }
    }
    t.app.make(Router).aliasMiddleware('stamp', Stamp)
    t.app.make(ConfigRepository).set('live.persistent_middleware', ['stamp'])
    t.app.make(Router).get('/stamped', Account).middleware('stamp')
    const snapshot = await page('/stamped')
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'save' }] })).assertOk()
    expect(Account.calls).toEqual(['save:guest'])
  })

  test('a middleware that answers without calling next() is the update response and the action never runs', async () => {
    class Refuse {
      static active = false
      async handle(request: HttpRequest, next: Next) {
        return Refuse.active ? new Response('no', { status: 418 }) : next(request)
      }
    }
    t.app.make(Router).aliasMiddleware('refuse', Refuse)
    t.app.make(ConfigRepository).set('live.persistent_middleware', ['refuse'])
    t.app.make(Router).get('/refused', Account).middleware('refuse')
    const snapshot = await page('/refused')
    Refuse.active = true
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'save' }] })).assertStatus(418)
    expect(Account.calls).toEqual([])
  })

  test("a middleware that throws puts the update's own route back, and the update never runs", async () => {
    class Deny {
      async handle(): Promise<Response> {
        throw new Error('denied')
      }
    }
    const router = t.app.make(Router)
    router.aliasMiddleware('deny', Deny)
    router.get('/denied', Account).middleware('deny')
    const pass = persistentPass(router, ['deny'], 'GET', 'denied')
    const scope = t.app.createScope()
    const original: CurrentRoute = { route: router.post('/elsewhere', Account), parameters: {}, middleware: [] }
    scope.instance(CurrentRoute, original)
    let ran = false
    const update = async () => {
      ran = true
    }
    await expect(scope.run(() => throughMiddleware(scope, {} as HttpRequest, pass!, update))).rejects.toThrow('denied')
    expect(ran).toBe(false)
    expect(scope.make(CurrentRoute)).toBe(original)
  })

  test('a tampered snapshot is rejected before its page path picks the middleware', async () => {
    t.actingAs(testUser())
    const snapshot = await page('/account')
    expect(snapshot.memo.path).toBe('account')
    const tampered = { ...snapshot, memo: { ...snapshot.memo, path: 'open' } }
    ;(await postUpdate(t, { snapshot, calls: [{ method: 'logout' }] })).assertOk()
    ;(await postUpdate(t, { snapshot: tampered, calls: [{ method: 'save' }] })).assertStatus(403)
    expect(Account.calls).toEqual([])
  })

  test('a component mounted during an update keeps the page path, so its own updates are checked too', async () => {
    t.actingAs(testUser())
    const snapshot = await page('/reveal')
    expect(snapshot.memo.path).toBe('reveal')
    const response = await postUpdate(t, { snapshot, calls: [{ method: 'reveal' }] })
    const { components } = response.json() as { components: Array<{ effects: { html: string } }> }
    const [child] = snapshotsOf(components[0]!.effects.html)
    expect(child?.memo).toMatchObject({ name: 'badge', path: 'reveal', method: 'GET' })
  })
})

describe('persistentMiddleware()', () => {
  test("the page route's persistent middleware, after groups and withoutMiddleware", () => {
    const router = t.app.make(Router)
    router.get('/admin', Account).middleware('web', 'auth:web', 'verified', 'auth:web')
    router.get('/admin/open', Account).middleware('auth').withoutMiddleware('auth')
    const names = (path: string) => persistentMiddleware(router, ['auth', 'verified'], 'GET', path).map(({ cls, parameters }) => [cls.name, ...parameters].join(':'))
    expect(names('admin')).toEqual(['Authenticate:web', 'EnsureEmailIsVerified'])
    expect(names('/admin/open/')).toEqual([])
    expect(names('missing')).toEqual([])
    expect(persistentMiddleware(router, ['auth'], 'POST', 'admin')).toEqual([])
  })

  test("auth and guest come first, then the rest in route order, as Routing runs them around binding", () => {
    const router = t.app.make(Router)
    router.get('/reports/{report}', Account).middleware('can:view,report', 'verified', 'guest:web', 'auth')
    const names = persistentMiddleware(router, PERSISTENT_MIDDLEWARE, 'GET', 'reports/9').map(({ cls, parameters }) => [cls.name, ...parameters].join(':'))
    expect(names).toEqual(['RedirectIfAuthenticated:web', 'Authenticate', 'Authorize:view:report', 'EnsureEmailIsVerified'])
  })

  test("orders and binds like Routing's own dispatch (orderForBindings), route by route", () => {
    class Mark {
      async handle(request: HttpRequest, next: Next) {
        return next(request)
      }
    }
    const router = t.app.make(Router)
    expect(router).toBeInstanceOf(BaseRouter)
    const base = router as BaseRouter
    // A persistent alias whose class is also in the web group: Routing runs it before binding wherever a route lists it.
    base.aliasMiddleware('mark', Mark).pushMiddlewareToGroup('web', Mark)
    const persistent = [...PERSISTENT_MIDDLEWARE, 'mark']
    const routes = {
      'reports/9': base.get('/reports/{report}', Account).middleware('can:view,report', 'verified', 'guest:web', 'auth'),
      'marked/9': base.get('/marked/{report}', Account).middleware('web', 'can:view,report', 'mark:late', 'verified'),
    }
    const aliases = base.getMiddleware()
    const kept = new Set(persistent.map((name) => aliases[name]))
    const live = (entries: readonly PersistentMiddleware[]) => entries.filter((entry) => kept.has(entry.cls)).map(({ cls, parameters }) => [cls.name, ...parameters].join(':'))
    for (const [path, route] of Object.entries(routes)) {
      const resolved = resolveMiddleware(route.gatherMiddleware(), route.excludedMiddleware(), aliases, base.getMiddlewareGroups())
      const routing = orderForBindings(base, resolved)
      const pass = persistentPass(base, persistent, 'GET', path)
      expect(pass?.route).toBe(route)
      // Each route lists a persistent middleware that Routing moves, so its own order would not pass.
      expect(live(routing.middleware)).not.toEqual(live(resolved))
      expect(live(pass!.middleware)).toEqual(live(routing.middleware))
      expect(pass!.at).toBe(live(routing.middleware.slice(0, routing.at)).length)
    }
  })

  test('PERSISTENT_MIDDLEWARE re-applies auth, verified, guest, can and password.confirm', () => {
    expect(PERSISTENT_MIDDLEWARE).toEqual(['auth', 'verified', 'guest', 'can', 'password.confirm'])
  })

  test('a router without substituteBindings fails closed', () => {
    const router = { getRoutesByMatchOrder: () => [], getPatterns: () => ({}), getPatternVersion: () => 0, getMiddleware: () => ({}), getMiddlewareGroups: () => ({}) }
    expect(() => persistentMiddleware(router as never, ['auth'], 'GET', '/')).toThrow(LiveError)
  })

  test('another router implementation fails closed', () => {
    expect(() => persistentMiddleware({ getMiddlewareGroups: () => ({}) } as never, ['auth'], 'GET', '/')).toThrow(LiveError)
  })

  test('a router without getMiddlewareGroups fails closed', () => {
    const router = { getRoutesByMatchOrder: () => [], getPatterns: () => ({}), getPatternVersion: () => 0, getMiddleware: () => ({}) }
    expect(() => persistentMiddleware(router as never, ['auth'], 'GET', '/')).toThrow(LiveError)
  })

  test('a route without gatherMiddleware fails closed', () => {
    const route = { methods: ['GET'], match: () => ({}), excludedMiddleware: () => [] }
    const router = { getRoutesByMatchOrder: () => [route], getPatterns: () => ({}), getPatternVersion: () => 0, getMiddleware: () => ({}), getMiddlewareGroups: () => ({}), substituteBindings: async () => ({}) }
    expect(() => persistentMiddleware(router as never, ['auth'], 'GET', '/')).toThrow(LiveError)
  })
})
