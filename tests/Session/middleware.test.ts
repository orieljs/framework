import { HttpResponse } from '@orieljs/support'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ConfigRepository,
  CookieJar as CookieJarToken,
  Encrypter as EncrypterToken,
  ExceptionHandler,
  HttpRequest,
  Session,
  type Next,
} from '@orieljs/contracts'
import { Container, inject } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { CookieJar, CookieValuePrefix } from '@orieljs/cookie'
import { Encrypter } from '@orieljs/encryption'
import { Application } from '@orieljs/foundation'
import { ArraySessionHandler, FileSessionHandler, SessionManager, StartSession, Store, TokenMismatchError, VerifyCsrfToken } from '@orieljs/session'
import { afterAll, afterEach, describe, expect, test } from 'vitest'
import { fakeRequest, type FakeRequestOptions } from '../Cookie/support'

afterEach(() => Container.setInstance(undefined))

const encrypter = new Encrypter(new Uint8Array(32).fill(8))

function makeApp(session: Record<string, unknown> = {}, options: { jar?: boolean; http?: Record<string, unknown>; env?: string } = {}) {
  const app = new Application('/tmp/oriel-session-test')
  app.instance(
    ConfigRepository,
    new Repository({ app: { env: options.env ?? 'local' }, session: { driver: 'array', lifetime: 120, lottery: [0, 100], ...session }, http: options.http ?? {} }),
  )
  app.instance(EncrypterToken, encrypter)
  app.singleton(SessionManager, (c) => new SessionManager(c))
  app.scoped(Session, (c) => c.make(SessionManager).build(c))
  if (options.jar !== false) app.scoped(CookieJarToken, () => new CookieJar())
  return app
}

/** The Set-Cookie header of the named cookie on a response. */
const setCookie = (response: HttpResponse | Response, name: string) => response.headers.getSetCookie().find((c) => c.startsWith(`${name}=`))

type MiddlewareClass = new () => { handle(request: HttpRequest, next: Next): Promise<HttpResponse | Response> }

/** Run one request through a middleware built in a fresh request scope (the way Http builds middleware). */
async function send(app: Application, middleware: MiddlewareClass, options: FakeRequestOptions = {}, next?: Next) {
  const scope = app.createScope()
  const request = fakeRequest(options)
  scope.instance(HttpRequest, request)
  const response = await scope.run(() => scope.make(middleware).handle(request, next ?? (async () => new HttpResponse('ok'))))
  const jar = app.bound(CookieJarToken) ? scope.make(CookieJarToken) : undefined
  return { scope, response, session: scope.make(Session) as Store, jar }
}

describe('SessionManager', () => {
  test('builds a Store per scope with the configured driver; array/file handlers are shared, unknown drivers throw', () => {
    const app = makeApp({ cookie: 'my_session' })
    const manager = app.make(SessionManager)
    const one = manager.build(app.createScope())
    const two = manager.build(app.createScope())
    expect(one).toBeInstanceOf(Store)
    expect(one.getName()).toBe('my_session')
    expect(one.getHandler()).toBeInstanceOf(ArraySessionHandler)
    expect(one.getHandler()).toBe(two.getHandler())
    expect(manager.handler('file', app.createScope())).toBeInstanceOf(FileSessionHandler)
    expect(manager.handler('file', app.createScope())).toBe(manager.handler('file', app.createScope()))
    expect(manager.handler('database', app.createScope())).not.toBe(manager.handler('database', app.createScope()))
    expect(() => manager.handler('mongo', app)).toThrow('Driver [mongo] not supported.')
    expect(manager.getDefaultDriver()).toBe('array')
  })

  test('extend() registers a custom driver; encrypt: true builds an encrypted store', async () => {
    const app = makeApp({ driver: 'custom', encrypt: true })
    const custom = new ArraySessionHandler(120)
    app.make(SessionManager).extend('custom', () => custom)
    const store = app.make(SessionManager).build(app.createScope())
    expect(store.getHandler()).toBe(custom)
    await store.start()
    store.put('secret', 'v')
    await store.save()
    expect(custom.raw(store.getId())).not.toContain('secret')
  })
})

describe('StartSession', () => {
  const files = mkdtempSync(join(tmpdir(), 'oriel-start-session-'))
  afterAll(() => rmSync(files, { recursive: true, force: true }))

  test('a new visitor gets a session and a session cookie (on the response); the next request resumes it', async () => {
    const app = makeApp({ driver: 'file', files })
    const { session, response, jar } = await send(app, StartSession)
    expect(setCookie(response, 'oriel_session')).toMatch(
      new RegExp(`^oriel_session=${session.getId()}; Expires=.*; Max-Age=7200; Path=/; HttpOnly; SameSite=Lax$`),
    )
    expect(jar!.queued()).toEqual([])
    const again = await send(app, StartSession, { headers: { cookie: `oriel_session=${session.getId()}` } })
    expect(again.session.getId()).toBe(session.getId())
    expect(again.session.token()).toBe(session.token())
  })

  test('the session is started before the route runs and saved (with flash data aged) after it', async () => {
    const app = makeApp({ driver: 'custom' })
    const handler = new ArraySessionHandler(120)
    app.make(SessionManager).extend('custom', () => handler)
    let startedInside = false
    const first = await send(app, StartSession, { method: 'POST' }, async () => {
      const session = inject(Session) as Store
      startedInside = session.isStarted()
      session.flash('status', 'Saved!')
      return new HttpResponse('inner')
    })
    expect(startedInside).toBe(true)
    expect(await first.response.text()).toBe('inner')
    expect(first.session.isStarted()).toBe(false)

    let status: unknown
    const cookie = { headers: { cookie: `oriel_session=${first.session.getId()}` } }
    await send(app, StartSession, cookie, async () => {
      status = inject(Session).get('status')
      return new HttpResponse('x')
    })
    expect(status).toBe('Saved!')
    const third = await send(app, StartSession, cookie)
    expect(third.session.has('status')).toBe(false)
  })

  test('a forged or malformed session id from the cookie is replaced', async () => {
    const app = makeApp({ driver: 'file', files })
    const { session } = await send(app, StartSession, { headers: { cookie: 'oriel_session=../../../etc/passwd' } })
    expect(session.getId()).toMatch(/^[a-zA-Z0-9]{40}$/)
  })

  test('remembers the previous URL for GET requests only (not POST, AJAX or prefetch)', async () => {
    const app = makeApp()
    const previous = async (options: FakeRequestOptions) => (await send(app, StartSession, options)).session.previousUrl()
    expect(await previous({ url: 'http://localhost/posts?page=2' })).toBe('http://localhost/posts?page=2')
    expect(await previous({ method: 'POST', url: 'http://localhost/posts' })).toBeUndefined()
    expect(await previous({ url: 'http://localhost/a', headers: { 'x-requested-with': 'XMLHttpRequest' } })).toBeUndefined()
    expect(await previous({ url: 'http://localhost/a', headers: { purpose: 'prefetch' } })).toBeUndefined()
  })

  test('the array driver sends the cookie like the others; no driver skips the middleware entirely', async () => {
    expect(setCookie((await send(makeApp(), StartSession)).response, 'oriel_session')).toBeDefined()
    const { response, session } = await send(makeApp({ driver: null }), StartSession)
    expect(await response.text()).toBe('ok')
    expect(session.isStarted()).toBe(false)
  })

  test('expire_on_close sends a browser-session cookie; the cookie is set on the response with or without a jar', async () => {
    const withJar = await send(makeApp({ driver: 'cookie', expire_on_close: true }), StartSession)
    expect(setCookie(withJar.response, 'oriel_session')).not.toMatch(/Max-Age|Expires/)
    const noJar = makeApp({ driver: 'file', files, domain: 'x.test', secure: true }, { jar: false })
    const { response, session } = await send(noJar, StartSession)
    expect(response.headers.getSetCookie()[0]).toMatch(
      new RegExp(`^oriel_session=${session.getId()}; Expires=.*; Max-Age=7200; Path=/; Domain=x.test; Secure; HttpOnly; SameSite=Lax$`),
    )
  })

  test('with session.secure left null/undefined, an HTTPS request gets a Secure session cookie (HTTP does not)', async () => {
    const app = makeApp({ driver: 'file', files })
    const https = await send(app, StartSession, { url: 'https://example.com/' })
    expect(setCookie(https.response, 'oriel_session')).toMatch(/; Secure/)
    const http = await send(app, StartSession, { url: 'http://example.com/' })
    expect(setCookie(http.response, 'oriel_session')).not.toMatch(/; Secure/)
  })

  test('the lottery garbage-collects expired sessions', async () => {
    const app = makeApp({ driver: 'custom', lottery: [1, 1], lifetime: 5 })
    let collected: number | undefined
    const handler = new ArraySessionHandler(5)
    handler.gc = async (seconds: number) => {
      collected = seconds
    }
    app.make(SessionManager).extend('custom', () => handler)
    await send(app, StartSession)
    expect(collected).toBe(300)
  })
})

test("a clean-up that fails (a deadlock between two processes cleaning at once) is reported, and the page is still sent", async () => {
  const app = makeApp({ driver: 'custom', lottery: [1, 1], lifetime: 5 })
  const reported: unknown[] = []
  app.instance(ExceptionHandler, { report: async (error: unknown) => void reported.push(error), render: async () => new HttpResponse('error', { status: 500 }) } as never)
  const handler = new ArraySessionHandler(5)
  handler.gc = async () => {
    throw new Error('deadlock detected')
  }
  app.make(SessionManager).extend('custom', () => handler)
  const { response } = await send(app, StartSession)
  expect([response.status, await response.text()]).toEqual([200, 'ok'])
  expect(reported.map((error) => (error as Error).message)).toEqual(['deadlock detected'])
})

describe('VerifyCsrfToken', () => {
  /** Starts a session in the scope and returns its token, then runs VerifyCsrfToken. */
  async function csrf(options: FakeRequestOptions, config: { http?: Record<string, unknown>; env?: string; console?: boolean; tokenFor?: (token: string) => FakeRequestOptions } = {}) {
    const app = makeApp({}, { http: config.http ?? {}, env: config.env ?? 'local' })
    if (config.console === true) app.setRunningInConsole(true)
    const scope = app.createScope()
    const session = scope.make(Session)
    await session.start()
    const request = fakeRequest({ ...options, ...(config.tokenFor?.(session.token()) ?? {}) })
    scope.instance(HttpRequest, request)
    const run = () => scope.run(() => scope.make(VerifyCsrfToken).handle(request, async () => new HttpResponse('passed')))
    return { run, session, jar: () => scope.make(CookieJarToken) }
  }

  test('reads (GET, HEAD, OPTIONS) pass and receive the XSRF-TOKEN cookie (not HTTP-only)', async () => {
    for (const method of ['GET', 'HEAD', 'OPTIONS']) {
      const { run, session, jar } = await csrf({ method })
      const response = await run()
      expect(response.headers.getSetCookie()).toHaveLength(1)
      expect(setCookie(response, 'XSRF-TOKEN')).toMatch(new RegExp(`^XSRF-TOKEN=${session.token()}; Expires=.*; Max-Age=7200; Path=/; SameSite=Lax$`))
      expect(jar().queued()).toEqual([])
    }
  })

  test('with session.secure left null/undefined, the XSRF-TOKEN cookie is Secure on an HTTPS request only', async () => {
    const { run: runHttps } = await csrf({ method: 'GET', url: 'https://example.com/' })
    expect(setCookie(await runHttps(), 'XSRF-TOKEN')).toMatch(/; Secure/)

    const { run: runHttp } = await csrf({ method: 'GET', url: 'http://example.com/' })
    expect(setCookie(await runHttp(), 'XSRF-TOKEN')).not.toMatch(/; Secure/)
  })

  test.each(['POST', 'PUT', 'PATCH', 'DELETE'])('%s without a token is rejected with a 419 TokenMismatchError', async (method) => {
    const { run } = await csrf({ method })
    const error = await run().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(TokenMismatchError)
    expect(error).toMatchObject({ kind: 'TokenMismatch', status: 419, message: 'CSRF token mismatch.' })
  })

  test('a wrong token is rejected', async () => {
    const { run } = await csrf({ method: 'POST', input: { _token: 'x'.repeat(40) } })
    await expect(run()).rejects.toThrow(TokenMismatchError)
  })

  test('accepts the _token input, the X-CSRF-TOKEN header and the encrypted X-XSRF-TOKEN header', async () => {
    const viaInput = await csrf({ method: 'POST' }, { tokenFor: (token) => ({ input: { _token: token } }) })
    expect(await (await viaInput.run()).text()).toBe('passed')
    const viaHeader = await csrf({ method: 'POST' }, { tokenFor: (token) => ({ headers: { 'X-CSRF-TOKEN': token } }) })
    expect(await (await viaHeader.run()).text()).toBe('passed')
    const xsrf = (token: string) => encrypter.encrypt(CookieValuePrefix.create('XSRF-TOKEN', encrypter.getKey()) + token, false)
    const viaXsrf = await csrf({ method: 'POST' }, { tokenFor: (token) => ({ headers: { 'X-XSRF-TOKEN': xsrf(token) } }) })
    expect(await (await viaXsrf.run()).text()).toBe('passed')
    const garbage = await csrf({ method: 'POST', headers: { 'X-XSRF-TOKEN': 'garbage' } })
    await expect(garbage.run()).rejects.toThrow(TokenMismatchError)
  })

  test('http.csrf_except patterns (paths or full URLs) and the class except list skip the check', async () => {
    const http = { csrf_except: ['/stripe/*', 'http://localhost/hooks/github'] }
    expect(await (await (await csrf({ method: 'POST', url: 'http://localhost/stripe/webhook' }, { http })).run()).text()).toBe('passed')
    expect(await (await (await csrf({ method: 'POST', url: 'http://localhost/hooks/github' }, { http })).run()).text()).toBe('passed')
    await expect((await csrf({ method: 'POST', url: 'http://localhost/other' }, { http })).run()).rejects.toThrow(TokenMismatchError)

    class Custom extends VerifyCsrfToken {
      protected override except = ['api/*']
    }
    const app = makeApp()
    const scope = app.createScope()
    await scope.make(Session).start()
    const request = fakeRequest({ method: 'POST', url: 'http://localhost/api/posts' })
    scope.instance(HttpRequest, request)
    const response = await scope.run(() => scope.make(Custom).handle(request, async () => new HttpResponse('passed')))
    expect(await response.text()).toBe('passed')
  })

  test('the check is skipped only when running unit tests in the console', async () => {
    await expect((await csrf({ method: 'POST' }, { env: 'testing' })).run()).rejects.toThrow(TokenMismatchError)
    expect(await (await (await csrf({ method: 'POST' }, { env: 'testing', console: true })).run()).text()).toBe('passed')
  })

  test('after invalidate() (no token) every write is rejected', async () => {
    const { run, session } = await csrf({ method: 'POST', input: { _token: '' } })
    await session.invalidate()
    await expect(run()).rejects.toThrow(TokenMismatchError)
  })

  test('after invalidate() without a new token, no XSRF-TOKEN=undefined cookie is queued on a read', async () => {
    const { run, session } = await csrf({ method: 'GET' })
    await session.invalidate()
    expect(session.token()).toBeUndefined()
    const response = await run()
    expect(await response.text()).toBe('passed')
    expect(setCookie(response, 'XSRF-TOKEN')).toBeUndefined()
  })
})

describe('cookies on the response', () => {
  test('the session cookie is on the response even without AddQueuedCookiesToResponse, and not twice', async () => {
    const { response, jar } = await send(makeApp({ driver: 'array' }), StartSession)
    const cookies = response.headers.getSetCookie().filter((c) => c.startsWith('oriel_session='))
    expect(cookies).toHaveLength(1)
    expect(jar!.queued()).toEqual([])
  })
})

describe('immutable responses', () => {
  test('a Response.redirect() (immutable headers) still gets the session cookie', async () => {
    const { response } = await send(makeApp(), StartSession, {}, async () => HttpResponse.from(Response.redirect('http://localhost/next', 302)))
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('http://localhost/next')
    expect(setCookie(response, 'oriel_session')).toBeDefined()
  })
})

describe.skipIf(!process.env.REDIS_URL)('redis driver (needs REDIS_URL)', () => {
  test('stores the session in Redis with a TTL and reads it back', async () => {
    const app = makeApp({ driver: 'redis', lifetime: 1 })
    app.make(ConfigRepository).set('database.redis.default', { url: process.env.REDIS_URL })
    const manager = app.make(SessionManager)
    try {
      const store = manager.build(app.createScope())
      await store.start()
      store.put('name', 'Ann')
      await store.save()
      expect(await (await manager.redis()).ttl(`oriel_session:${store.getId()}`)).toBeGreaterThan(0)
      const again = manager.build(app.createScope())
      again.setId(store.getId())
      await again.start()
      expect(again.get('name')).toBe('Ann')
      await again.invalidate()
      expect(await (await manager.redis()).exists(`oriel_session:${store.getId()}`)).toBe(0)
    } finally {
      await manager.disconnect()
    }
  })
})
