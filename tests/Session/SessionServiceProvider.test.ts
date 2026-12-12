import { HttpResponse } from '@orieljs/support'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  ConfigRepository,
  DatabaseManager,
  HttpRequest,
  Router,
  Session as SessionToken,
  type Container as ContainerContract,
  type Middleware,
  type MiddlewareReference,
  type Next,
} from '@orieljs/contracts'
import { Container, inject } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { AddQueuedCookiesToResponse, CookieServiceProvider, EncryptCookies, parseSetCookie } from '@orieljs/cookie'
import { EncryptionServiceProvider } from '@orieljs/encryption'
import { Application } from '@orieljs/foundation'
import {
  Session,
  SessionManager,
  SessionMessageBag,
  SessionServiceProvider,
  StartSession,
  Store,
  TokenMismatchError,
  VerifyCsrfToken,
  csrfToken,
  errors,
  old,
  session,
} from '@orieljs/session'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { fakeRequest, type FakeRequestOptions } from '../Cookie/support'
import { FakeDatabase } from './support'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oriel-session-app-'))
})
afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
  Container.setInstance(undefined)
})

function fakeRouter() {
  const groups: Record<string, MiddlewareReference[]> = { web: [] }
  const router = {
    pushMiddlewareToGroup(group: string, middleware: MiddlewareReference) {
      ;(groups[group] ??= []).push(middleware)
      return router
    },
  }
  return { router: router as unknown as Router, groups }
}

async function boot(config: Record<string, unknown> = {}, router?: Router) {
  const app = new Application(dir)
  app.instance(ConfigRepository, new Repository({ app: { key: `base64:${Buffer.alloc(32, 6).toString('base64')}` }, ...config }))
  if (router !== undefined) app.instance(Router, router)
  await app.register(EncryptionServiceProvider)
  await app.register(CookieServiceProvider)
  await app.register(SessionServiceProvider)
  await app.boot()
  return app
}

describe('SessionServiceProvider', () => {
  test('merges Laravel 11 session defaults', async () => {
    const app = await boot()
    expect(app.make(ConfigRepository).get('session')).toEqual({
      driver: 'database',
      lifetime: 120,
      expire_on_close: false,
      encrypt: false,
      files: app.storagePath('framework/sessions'),
      connection: null,
      table: 'sessions',
      lottery: [2, 100],
      cookie: 'oriel_session',
      path: '/',
      domain: null,
      secure: null,
      http_only: true,
      same_site: 'lax',
      client_details: false,
    })
  })

  test('session.client_details is off by default', async () => {
    const app = await boot()
    expect(app.make(ConfigRepository).get('session.client_details')).toBe(false)
  })

  test('the database driver passes client_details to the handler', async () => {
    for (const [setting, address] of [[undefined, null], [false, null], [true, '127.0.0.1']] as const) {
      const db = new FakeDatabase()
      const app = await boot({ session: { driver: 'database', ...(setting === undefined ? {} : { client_details: setting }) } })
      const scope = app.createScope()
      scope.instance(DatabaseManager, { connection: () => db } as unknown as DatabaseManager)
      scope.instance(HttpRequest, fakeRequest())
      await app.make(SessionManager).handler('database', scope).write('a'.repeat(40), 'x')
      expect(db.rows('sessions')[0]!.ip_address).toBe(address)
    }
  })

  test('binds a SessionManager singleton and a scoped Session (one per scope; never on the root)', async () => {
    const app = await boot({ session: { driver: 'array' } })
    expect(app.make(SessionManager)).toBe(app.make(SessionManager))
    const scope = app.createScope()
    const store = scope.make(SessionToken)
    expect(store).toBeInstanceOf(Store)
    expect(scope.make(SessionToken)).toBe(store)
    expect(app.createScope().make(SessionToken)).not.toBe(store)
    expect(() => app.make(SessionToken)).toThrow(/outside a scope/)
  })

  test('boot() pushes StartSession then VerifyCsrfToken into web, after the cookie middleware', async () => {
    const { router, groups } = fakeRouter()
    await boot({}, router)
    expect(groups.web).toEqual([EncryptCookies, AddQueuedCookiesToResponse, StartSession, VerifyCsrfToken])
  })

  test('the Session facade and the session/old/csrfToken/errors helpers read the scope\'s session', async () => {
    const app = await boot({ session: { driver: 'array' } })
    const scope = app.createScope()
    await scope.run(async () => {
      await session().start()
      session({ theme: 'dark' })
      expect(session('theme')).toBe('dark')
      expect(session('missing', 'x')).toBe('x')
      expect(Session.get('theme')).toBe('dark')
      expect(csrfToken()).toBe(Session.token())
      Session.flashInput({ email: 'ann@example.com' })
      expect(old('email')).toBe('ann@example.com')
      expect(old('name', 'none')).toBe('none')
      Session.flash('errors', { default: { email: ['The email field is required.', 'Too short.'] }, login: { password: ['Wrong.'] } })
      expect(errors()).toBeInstanceOf(SessionMessageBag)
      expect(errors().first('email')).toBe('The email field is required.')
      expect(errors().get('email')).toHaveLength(2)
      expect(errors().has('name')).toBe(false)
      expect(errors('login').all()).toEqual(['Wrong.'])
      expect(errors('login').toObject()).toEqual({ password: ['Wrong.'] })
      expect(errors('nope').isEmpty()).toBe(true)
      expect(errors().count()).toBe(2)
    })
  })

  test('old() and errors() are empty outside a request (the application itself, or no container)', async () => {
    const app = await boot({ session: { driver: 'array' } })
    app.run(() => {
      expect(old('email')).toBeUndefined()
      expect(old('email', 'fallback')).toBe('fallback')
      expect(errors().isEmpty()).toBe(true)
      expect(() => csrfToken()).toThrow(/outside a scope/)
    })
    Container.setInstance(undefined)
    expect(old('email', 'x')).toBe('x')
    expect(errors('login').isEmpty()).toBe(true)
  })

  test('Session.extend() registers a driver on the SessionManager from a provider\'s boot()', async () => {
    const app = await boot({ session: { driver: 'memory' } })
    app.run(() => Session.extend('memory', () => ({ read: async () => '', write: async () => {}, destroy: async () => {}, gc: async () => {} })))
    await expect(app.createScope().make(SessionToken).start()).resolves.toBeUndefined()
  })
})

describe('the web stack end to end (EncryptCookies → AddQueuedCookies → StartSession → VerifyCsrfToken)', () => {
  const stack: Array<new () => Middleware> = [EncryptCookies, AddQueuedCookiesToResponse, StartSession, VerifyCsrfToken]

  /** A tiny stand-in for Http's pipeline: builds each middleware in the request scope and nests them. */
  async function handle(app: Application, options: FakeRequestOptions, action: () => Response | Promise<HttpResponse | Response>) {
    const scope: ContainerContract = app.createScope()
    const request = fakeRequest(options)
    scope.instance(HttpRequest, request)
    return scope.run(async () => {
      const run = (index: number): Next => async (r) => HttpResponse.from(await (index === stack.length ? action() : scope.make(stack[index]!).handle(r, run(index + 1))))
      try {
        return await run(0)(request)
      } catch (error) {
        if (error instanceof TokenMismatchError) return new Response(error.message, { status: error.status })
        throw error
      }
    })
  }

  /** The browser's cookie header after a response. */
  const cookieHeader = (response: HttpResponse | Response) =>
    response.headers
      .getSetCookie()
      .map((header) => header.split(';')[0])
      .join('; ')

  test('a GET issues encrypted session and XSRF cookies; a POST with them and X-XSRF-TOKEN passes; flash survives', async () => {
    const app = await boot({ session: { driver: 'file', files: join(dir, 'sessions') } })

    const first = await handle(app, { url: 'http://localhost/form' }, () => {
      inject(SessionToken).flash('status', 'Welcome')
      return new Response('form')
    })
    const cookies = first.headers.getSetCookie().map(parseSetCookie)
    // VerifyCsrfToken is the inner middleware, so its cookie is queued first.
    expect(cookies.map((c) => c.name)).toEqual(['XSRF-TOKEN', 'oriel_session'])
    expect(cookies[1]!.value).not.toMatch(/^[a-zA-Z0-9]{40}$/) // encrypted, not the raw id
    expect(cookies[0]!.attributes).not.toContain('HttpOnly')
    expect(cookies[1]!.attributes).toContain('HttpOnly')

    const xsrf = cookies[0]!.value
    let status: unknown
    const second = await handle(
      app,
      { method: 'POST', url: 'http://localhost/form', headers: { cookie: cookieHeader(first), 'X-XSRF-TOKEN': xsrf } },
      () => {
        status = inject(SessionToken).get('status')
        return new Response('saved')
      },
    )
    expect(second.status).toBe(200)
    expect(await second.text()).toBe('saved')
    expect(status).toBe('Welcome')

    const forged = await handle(app, { method: 'POST', headers: { cookie: cookieHeader(first), 'X-CSRF-TOKEN': 'nope' } }, () => new Response('x'))
    expect(forged.status).toBe(419)
    const noCookies = await handle(app, { method: 'POST', headers: { 'X-XSRF-TOKEN': xsrf } }, () => new Response('x'))
    expect(noCookies.status).toBe(419)
  })
})
