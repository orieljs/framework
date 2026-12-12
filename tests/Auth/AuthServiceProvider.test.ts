import { HttpResponse } from '@orieljs/support'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  AuthFactory,
  ConfigRepository,
  DatabaseManager,
  Gate as GateToken,
  HttpRequest,
  PasswordBroker as PasswordBrokerToken,
  Router,
  Session as SessionToken,
  type Middleware,
  type MiddlewareClass,
  type MiddlewareReference,
  type Next,
} from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { CookieServiceProvider, parseSetCookie } from '@orieljs/cookie'
import { EncryptionServiceProvider } from '@orieljs/encryption'
import { Application } from '@orieljs/foundation'
import { HashingServiceProvider } from '@orieljs/hashing'
import { SessionServiceProvider } from '@orieljs/session'
import {
  AccessGate,
  Auth,
  AuthManager,
  AuthServiceProvider,
  Authenticate,
  AuthenticateSession,
  AuthenticationError,
  Authorize,
  EnsureEmailIsVerified,
  RequirePassword,
  Gate,
  HasApiTokens,
  Password,
  PasswordBroker,
  PasswordBrokerManager,
  RedirectIfAuthenticated,
  TokenRepository,
  auth,
  TwoFactorChallenge,
} from '@orieljs/auth'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { fakeRequest, type FakeRequestOptions } from '../Cookie/support'
import { User, db, resetDatabase } from './support'

class ApiUser extends HasApiTokens(User) {
  static override table = 'users'
}

let base: string
beforeEach(() => {
  resetDatabase()
  base = join(import.meta.dirname, `.tmp-app-policies-${process.pid}-${Math.random().toString(36).slice(2)}`)
  mkdirSync(join(base, 'app', 'Policies'), { recursive: true })
})
afterEach(() => {
  rmSync(base, { recursive: true, force: true })
  Container.setInstance(undefined)
})

function fakeRouter() {
  const aliases: Record<string, MiddlewareClass> = {}
  const groups: Record<string, MiddlewareReference[]> = { web: [] }
  const router = {
    aliasMiddleware(name: string, middleware: MiddlewareClass) {
      aliases[name] = middleware
      return router
    },
    pushMiddlewareToGroup(group: string, middleware: MiddlewareReference) {
      ;(groups[group] ??= []).push(middleware)
      return router
    },
  }
  return { router: router as unknown as Router, aliases, groups }
}

async function boot(options: { router?: Router; auth?: Record<string, unknown> } = {}) {
  const app = new Application(base)
  app.instance(
    ConfigRepository,
    new Repository({
      app: { key: `base64:${Buffer.alloc(32, 9).toString('base64')}` },
      hashing: { bcrypt: { rounds: 4 } },
      session: { driver: 'database' },
      auth: options.auth ?? {
        defaults: { guard: 'web', passwords: 'users' },
        guards: { web: { driver: 'session', provider: 'users' }, token: { driver: 'token', provider: 'users', expiration: null } },
        providers: { users: { driver: 'eloquent', model: ApiUser } },
        passwords: { users: { provider: 'users', table: 'password_reset_tokens', expire: 60, throttle: 60 } },
      },
    }),
  )
  app.instance(DatabaseManager, db)
  if (options.router !== undefined) app.instance(Router, options.router)
  for (const provider of [EncryptionServiceProvider, HashingServiceProvider, CookieServiceProvider, SessionServiceProvider, AuthServiceProvider]) {
    await app.register(provider)
  }
  await app.boot()
  return app
}

describe('AuthServiceProvider', () => {
  test('merges Laravel 11 auth defaults (with the token guard)', async () => {
    const app = new Application(base)
    app.instance(ConfigRepository, new Repository({}))
    await app.register(AuthServiceProvider)
    expect(app.make(ConfigRepository).get('auth')).toEqual({
      defaults: { guard: 'web', passwords: 'users' },
      guards: { web: { driver: 'session', provider: 'users' }, token: { driver: 'token', provider: 'users', expiration: null } },
      providers: { users: { driver: 'eloquent', model: null } },
      passwords: { users: { provider: 'users', table: 'password_reset_tokens', expire: 60, throttle: 60 } },
      password_timeout: 10800,
      two_factor: {
        enabled: false,
        methods: ['email', 'app'],
        default: 'email',
        code_ttl: 600,
        pending_ttl: 600,
        max_attempts: 5,
        resend_after: 30,
        window: 1,
        recovery_codes: 8,
      },
    })
  })

  test('binds AuthFactory (also as the AuthManager class), Gate, PasswordBroker and TokenRepository as singletons', async () => {
    const app = await boot()
    expect(app.make(AuthFactory)).toBeInstanceOf(AuthManager)
    expect(app.make(AuthFactory)).toBe(app.make(AuthFactory))
    expect(app.make(AuthManager)).toBe(app.make(AuthFactory))
    expect(app.make(GateToken)).toBeInstanceOf(AccessGate)
    expect(app.make(PasswordBrokerToken)).toBeInstanceOf(PasswordBroker)
    expect(app.make(PasswordBrokerToken)).toBe(app.make(PasswordBrokerManager).broker())
    expect(app.make(TokenRepository)).toBe(app.make(TokenRepository))
  })

  test('boot() aliases auth, auth.session, guest, can, verified, password.confirm and two-factor.challenge when a Router is bound', async () => {
    const { router, aliases, groups } = fakeRouter()
    await boot({ router })
    expect(aliases).toEqual({
      auth: Authenticate,
      'auth.session': AuthenticateSession,
      guest: RedirectIfAuthenticated,
      can: Authorize,
      verified: EnsureEmailIsVerified,
      'password.confirm': RequirePassword,
      'two-factor.challenge': TwoFactorChallenge,
    })
    expect(groups.web).toHaveLength(4) // the cookie and session middleware, not Auth's
  })

  test('boot() discovers app/Policies/*Policy files (default or named export)', async () => {
    writeFileSync(
      join(base, 'app', 'Policies', 'PostPolicy.ts'),
      'export default class PostPolicy {\n  update(user: { getAuthIdentifier(): unknown }, post: { userId: unknown }) {\n    return user.getAuthIdentifier() === post.userId\n  }\n}\n',
    )
    writeFileSync(join(base, 'app', 'Policies', 'CommentPolicy.js'), 'export class CommentPolicy {\n  delete() {\n    return true\n  }\n}\n')
    writeFileSync(join(base, 'app', 'Policies', 'helpers.ts'), 'export const x = 1\n')
    const app = await boot()
    class Post {
      constructor(readonly userId: number) {}
    }
    class Comment {}
    const ann = await ApiUser.create({ name: 'Ann', email: 'ann@example.com' })
    const gate = (app.make(GateToken) as AccessGate).forUser(ann)
    expect(await gate.allows('update', new Post(1))).toBe(true)
    expect(await gate.allows('update', new Post(2))).toBe(false)
    expect(await gate.allows('delete', new Comment())).toBe(true)
    expect(gate.getPolicyFor('helpers')).toBeUndefined()
  })

  test('the Auth, Gate and Password facades and the auth() helper', async () => {
    const app = await boot()
    await ApiUser.create({ name: 'Ann', email: 'ann@example.com', password: '$2y$04$Y.28TVBNUlY9GBqtH97dq.nxNrkjXTOsDQ3IsT4EOUat8aIFik0QG' })
    const scope = app.createScope()
    await scope.run(async () => {
      await scope.make(SessionToken).start()
      expect(auth()).toBe(app.make(AuthFactory))
      expect(await Auth.attempt({ email: 'ann@example.com', password: 'secret' })).toBe(true)
      expect(await Auth.id()).toBe(1)
      expect(await auth('web').check()).toBe(true)
      Gate.define('is-ann', (user) => user?.getAuthIdentifier() === 1)
      expect(await Gate.allows('is-ann')).toBe(true)
      expect(Password.broker()).toBe(app.make(PasswordBrokerToken))
      expect(await Password.sendResetLink({ email: 'ann@example.com' }, () => {})).toBe('passwords.sent')
    })
  })
})

describe('end to end: session login and auth:token', () => {
  /** Stand-in for Http's pipeline: the `web` group (from the fake router), then the route middleware, then the action. */
  async function handle(
    app: Application,
    groups: Record<string, MiddlewareReference[]>,
    route: Array<[MiddlewareClass, ...string[]]>,
    options: FakeRequestOptions,
    action: () => HttpResponse | Response | Promise<HttpResponse | Response>,
  ) {
    const scope = app.createScope()
    const request = fakeRequest(options)
    scope.instance(HttpRequest, request)
    const stack: Array<[MiddlewareClass, string[]]> = [
      ...(groups.web ?? []).map((m) => [m as MiddlewareClass, []] as [MiddlewareClass, string[]]),
      ...route.map(([m, ...p]) => [m, p] as [MiddlewareClass, string[]]),
    ]
    return scope.run(async () => {
      const run = (index: number): Next => async (r) => {
        if (index === stack.length) return HttpResponse.from(await action())
        const [cls, parameters] = stack[index]!
        return HttpResponse.from(await (scope.make(cls) as Middleware).handle(r, run(index + 1), ...parameters))
      }
      return { response: await run(0)(request), request }
    })
  }
  const cookiesOf = (response: HttpResponse | Response) => response.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')

  test('log in with the session guard, then reach an auth route; guests are rejected', async () => {
    const { router, groups } = fakeRouter()
    const app = await boot({ router })
    await ApiUser.create({ name: 'Ann', email: 'ann@example.com', password: '$2y$04$Y.28TVBNUlY9GBqtH97dq.nxNrkjXTOsDQ3IsT4EOUat8aIFik0QG' })

    const form = await handle(app, groups, [], { url: 'http://app.test/login' }, () => new HttpResponse('form'))
    const xsrf = form.response.headers.getSetCookie().map(parseSetCookie).find((c) => c.name === 'XSRF-TOKEN')!.value
    const login = await handle(
      app,
      groups,
      [[RedirectIfAuthenticated]],
      { method: 'POST', url: 'http://app.test/login', headers: { cookie: cookiesOf(form.response), 'X-XSRF-TOKEN': xsrf } },
      async () => {
        const ok = await Auth.attempt({ email: 'ann@example.com', password: 'secret' })
        return new HttpResponse(null, { status: ok ? 302 : 422, headers: { Location: '/dashboard' } })
      },
    )
    expect(login.response.status).toBe(302)
    expect(db.rows('sessions')[0]!.user_id).toBe(1)

    const dashboard = await handle(app, groups, [[Authenticate]], { url: 'http://app.test/dashboard', headers: { cookie: cookiesOf(login.response) } }, () =>
      new HttpResponse('dashboard'),
    )
    expect(await dashboard.response.text()).toBe('dashboard')
    expect(((await dashboard.request.user()) as ApiUser).getAttribute('name')).toBe('Ann')

    const again = await handle(app, groups, [[RedirectIfAuthenticated]], { url: 'http://app.test/login', headers: { cookie: cookiesOf(login.response) } }, () =>
      new HttpResponse('form'),
    )
    expect(again.response.status).toBe(302)

    await expect(handle(app, groups, [[Authenticate]], { url: 'http://app.test/dashboard' }, () => new HttpResponse('x'))).rejects.toBeInstanceOf(
      AuthenticationError,
    )
  })

  test('auth:token authenticates a bearer token and makes it the default guard for the request', async () => {
    const app = await boot()
    const ann = await ApiUser.create({ name: 'Ann', email: 'ann@example.com' })
    const { plainTextToken } = await app.run(() => ann.createToken('cli', ['posts:read']))
    let seen: unknown
    const { request } = await handle(app, {}, [[Authenticate, 'token']], { json: true, headers: { authorization: `Bearer ${plainTextToken}` } }, async () => {
      seen = [(await Auth.user())?.getAuthIdentifier(), ((await Auth.user()) as ApiUser).tokenCan('posts:read')]
      return new HttpResponse('ok')
    })
    expect(seen).toEqual([1, true])
    expect(((await request.user('token')) as ApiUser).getAttribute('email')).toBe('ann@example.com')
    await expect(handle(app, {}, [[Authenticate, 'token']], { json: true, headers: { authorization: 'Bearer 1|wrong' } }, () => new HttpResponse('x'))).rejects.toMatchObject({
      status: 401,
      guards: ['token'],
    })
  })
})
