import { ConfigRepository, Router } from '@orieljs/framework/contracts'
import type { HttpRequest, Next } from '@orieljs/framework/contracts'
import { LiveError, persistentMiddleware } from '@orieljs/live'
import { beforeEach, describe, expect, test } from 'vitest'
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

  test('another router implementation fails closed', () => {
    expect(() => persistentMiddleware({ getMiddlewareGroups: () => ({}) } as never, ['auth'], 'GET', '/')).toThrow(LiveError)
  })

  test('a router without getMiddlewareGroups fails closed', () => {
    const router = { getRoutesByMatchOrder: () => [], getPatterns: () => ({}), getPatternVersion: () => 0, getMiddleware: () => ({}) }
    expect(() => persistentMiddleware(router as never, ['auth'], 'GET', '/')).toThrow(LiveError)
  })

  test('a route without gatherMiddleware fails closed', () => {
    const route = { methods: ['GET'], match: () => ({}), excludedMiddleware: () => [] }
    const router = { getRoutesByMatchOrder: () => [route], getPatterns: () => ({}), getPatternVersion: () => 0, getMiddleware: () => ({}), getMiddlewareGroups: () => ({}) }
    expect(() => persistentMiddleware(router as never, ['auth'], 'GET', '/')).toThrow(LiveError)
  })
})
