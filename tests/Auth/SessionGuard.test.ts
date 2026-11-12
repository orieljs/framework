import { randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  ConfigRepository,
  CookieJar as CookieJarToken,
  Encrypter as EncrypterToken,
  EventDispatcher,
  Hasher,
  HttpRequest,
  Session,
  type Container as ContainerContract,
  type Guard,
} from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { CookieJar } from '@orieljs/cookie'
import { Encrypter } from '@orieljs/encryption'
import { Application } from '@orieljs/foundation'
import { BcryptHasher } from '@orieljs/hashing'
import { ArraySessionHandler, Store } from '@orieljs/session'
import { Attempting, AuthManager, CurrentDeviceLogout, Failed, InvalidPasswordError, Login, Logout, OtherDeviceLogout, SessionGuard, Validated } from '@orieljs/auth'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { fakeRequest, type FakeRequestOptions } from '../Cookie/support'
import { SECRET_HASH, User, createUser, db, resetDatabase } from './support'

let handler: ArraySessionHandler
let events: object[]

beforeEach(() => {
  resetDatabase()
  handler = new ArraySessionHandler(120)
  events = []
})
afterEach(() => Container.setInstance(undefined))

function makeApp(auth: Record<string, unknown> = {}, hashing: Record<string, unknown> = {}) {
  const app = new Application('/tmp/oriel-auth-test')
  app.instance(
    ConfigRepository,
    new Repository({
      auth: {
        defaults: { guard: 'web', provider: 'users' },
        guards: { web: { driver: 'session', provider: 'users' }, admin: { driver: 'session', provider: 'users' } },
        providers: { users: { driver: 'eloquent', model: User } },
        ...auth,
      },
      hashing: { rehash_on_login: true, ...hashing },
    }),
  )
  app.instance(Hasher, new BcryptHasher({ rounds: 4 }))
  app.instance(EventDispatcher, { dispatch: async (event: object) => (events.push(event), []) } as unknown as EventDispatcher)
  app.scoped(CookieJarToken, () => new CookieJar())
  app.scoped(Session, () => new Store('oriel_session', handler))
  app.singleton(AuthManager, (c) => new AuthManager(c))
  return app
}

/** A request scope whose session is resumed from `sessionId` and whose request carries `options`. */
async function request(app: Application, sessionId?: string, options: FakeRequestOptions = {}) {
  const scope: ContainerContract = app.createScope()
  const req = fakeRequest(options)
  scope.instance(HttpRequest, req)
  const session = scope.make(Session) as Store
  session.setId(sessionId)
  await session.start()
  const auth = app.make(AuthManager)
  const guard = () => scope.run(() => auth.guard()) as SessionGuard
  return { scope, req, session, auth, guard, jar: () => scope.make(CookieJarToken) }
}

describe('SessionGuard', () => {
  test('attempt() with valid credentials logs in: session key, new session id (same CSRF token), events', async () => {
    await createUser()
    const { guard, session } = await request(makeApp())
    const id = session.getId()
    const token = session.token()
    expect(await guard().attempt({ email: 'ann@example.com', password: 'secret' })).toBe(true)
    expect(session.get(guard().getName())).toBe(1)
    expect(guard().getName()).toMatch(/^login_web_[0-9a-f]{40}$/)
    expect(session.getId()).not.toBe(id)
    expect(session.token()).toBe(token)
    expect(await guard().check()).toBe(true)
    expect(((await guard().user()) as User).getAttribute('email')).toBe('ann@example.com')
    expect(events.map((e) => e.constructor)).toEqual([Attempting, Validated, Login])
  })

  test('attempt() with a wrong password or unknown user fails and fires Failed', async () => {
    await createUser()
    const { guard, session } = await request(makeApp())
    expect(await guard().attempt({ email: 'ann@example.com', password: 'nope' })).toBe(false)
    expect(await guard().attempt({ email: 'bob@example.com', password: 'secret' })).toBe(false)
    expect(session.has(guard().getName())).toBe(false)
    expect(await guard().guest()).toBe(true)
    expect(events.map((e) => e.constructor)).toEqual([Attempting, Failed, Attempting, Failed])
    expect((events[1] as Failed).user).toBeInstanceOf(User)
    expect((events[3] as Failed).user).toBeUndefined()
  })

  test('the next request finds the user through the session id', async () => {
    await createUser()
    const app = makeApp()
    const first = await request(app)
    await first.guard().attempt({ email: 'ann@example.com', password: 'secret' })
    await first.session.save()
    const second = await request(app, first.session.getId())
    expect(await second.guard().id()).toBe(1)
    expect(second.guard().hasUser()).toBe(false)
    expect((await second.guard().user())?.getAuthIdentifier()).toBe(1)
    expect(second.guard().hasUser()).toBe(true)
  })

  test('attempt() rehashes an outdated password when hashing.rehash_on_login is on', async () => {
    await createUser()
    const app = makeApp()
    app.instance(Hasher, new BcryptHasher({ rounds: 5 }))
    await (await request(app)).guard().attempt({ email: 'ann@example.com', password: 'secret' })
    expect(String(db.rows('users')[0]!.password)).toMatch(/^\$2y\$05\$/)

    resetDatabase()
    await createUser()
    const off = makeApp({}, { rehash_on_login: false })
    off.instance(Hasher, new BcryptHasher({ rounds: 5 }))
    await (await request(off)).guard().attempt({ email: 'ann@example.com', password: 'secret' })
    expect(db.rows('users')[0]!.password).toBe(SECRET_HASH)
  })

  test('remember me: sets a remember token, queues id|token|hash for five years, and logs in from the cookie later', async () => {
    await createUser()
    const app = makeApp()
    const first = await request(app)
    await first.guard().attempt({ email: 'ann@example.com', password: 'secret' }, true)
    const token = String(db.rows('users')[0]!.remember_token)
    expect(token).toMatch(/^[a-zA-Z0-9]{60}$/)
    const cookie = first.jar().queued()[0]!
    expect(cookie).toMatchObject({ name: first.guard().getRecallerName(), value: `1|${token}|${SECRET_HASH}`, minutes: 576000 })

    // A new browser session: no session data, only the remember cookie.
    const later = await request(app, undefined, { headers: { cookie: `${cookie.name}=${encodeURIComponent(cookie.value)}` } })
    expect((await later.guard().user())?.getAuthIdentifier()).toBe(1)
    expect(later.guard().viaRemember()).toBe(true)
    expect(later.session.get(later.guard().getName())).toBe(1)
  })

  test('a remember cookie with a wrong token or a malformed value logs nobody in', async () => {
    await createUser({ remember_token: 'a'.repeat(60) })
    const app = makeApp()
    const name = (await request(app)).guard().getRecallerName()
    for (const value of [`1|${'b'.repeat(60)}|x`, 'garbage', `1|${'a'.repeat(60)}`, `|${'a'.repeat(60)}|x`]) {
      const r = await request(app, undefined, { headers: { cookie: `${name}=${encodeURIComponent(value)}` } })
      expect(await r.guard().user()).toBeUndefined()
      expect(r.guard().viaRemember()).toBe(false)
    }
    const ok = await request(app, undefined, { headers: { cookie: `${name}=${encodeURIComponent(`1|${'a'.repeat(60)}|x`)}` } })
    expect(await ok.guard().check()).toBe(true)
  })

  test('logoutOtherDevices rehashes the password and keeps this session', async () => {
    await createUser()
    const app = makeApp()
    app.instance(EncrypterToken, new Encrypter(randomBytes(32)))
    const { guard, session } = await request(app)
    await guard().attempt({ email: 'ann@example.com', password: 'secret' })

    const user = (await guard().logoutOtherDevices('secret')) as User

    expect(user.getAuthPassword()).not.toBe(SECRET_HASH)
    expect(await new BcryptHasher({ rounds: 4 }).check('secret', user.getAuthPassword())).toBe(true)
    expect((await User.find(1))!.getAuthPassword()).toBe(user.getAuthPassword())
    expect(session.get('password_hash_web')).toMatch(/^[0-9a-f]{64}$/)
    expect(await guard().check()).toBe(true)
    expect(events.at(-1)).toBeInstanceOf(OtherDeviceLogout)
    expect((events.at(-1) as OtherDeviceLogout).user).toBe(user)
  })

  test('logoutOtherDevices with a wrong password throws InvalidPasswordError and changes nothing', async () => {
    await createUser()
    const { guard, session } = await request(makeApp())
    await guard().attempt({ email: 'ann@example.com', password: 'secret' })
    events.length = 0

    await expect(guard().logoutOtherDevices('wrong')).rejects.toBeInstanceOf(InvalidPasswordError)

    expect((await User.find(1))!.getAuthPassword()).toBe(SECRET_HASH)
    expect(session.has('password_hash_web')).toBe(false)
    expect(events).toEqual([])
  })

  test('logoutOtherDevices re-queues the remember cookie when this device was remembered', async () => {
    await createUser({ remember_token: 'tok' })
    const app = makeApp()
    app.instance(EncrypterToken, new Encrypter(randomBytes(32)))
    const name = (await request(app)).guard().getRecallerName()
    const { guard, jar } = await request(app, undefined, { headers: { cookie: `${name}=${encodeURIComponent(`1|tok|${SECRET_HASH}`)}` } })
    await guard().user()

    const user = (await guard().logoutOtherDevices('secret')) as User

    expect((jar() as CookieJar).queuedCookie(name)?.value).toBe(`1|tok|${user.getAuthPassword()}`)
  })

  test("logoutOtherDevices doesn't re-queue another user's remember cookie", async () => {
    await createUser({ remember_token: 'tok' })
    await createUser({ email: 'bo@example.com', remember_token: 'bo-token' })
    const app = makeApp()
    app.instance(EncrypterToken, new Encrypter(randomBytes(32)))
    const name = (await request(app)).guard().getRecallerName()
    const { guard, jar } = await request(app, undefined, { headers: { cookie: `${name}=${encodeURIComponent(`1|tok|${SECRET_HASH}`)}` } })
    await guard().user()
    await guard().login((await User.find(2))!)

    await guard().logoutOtherDevices('secret')

    expect((jar() as CookieJar).queuedCookie(name)?.value ?? '').not.toMatch(/^2\|/)
  })

  test('logoutOtherDevices does nothing for a guest', async () => {
    const { guard } = await request(makeApp())

    expect(await guard().logoutOtherDevices('secret')).toBeUndefined()
    expect(events).toEqual([])
  })

  test('logoutCurrentDevice keeps the remember token and dispatches CurrentDeviceLogout', async () => {
    await createUser({ remember_token: 'tok' })
    const app = makeApp()
    const name = (await request(app)).guard().getRecallerName()
    const { guard, session, jar } = await request(app, undefined, { headers: { cookie: `${name}=${encodeURIComponent(`1|tok|${SECRET_HASH}`)}` } })
    await guard().user()
    events.length = 0

    await guard().logoutCurrentDevice()

    expect((await User.find(1))!.getRememberToken()).toBe('tok')
    expect(session.has(guard().getName())).toBe(false)
    expect((jar() as CookieJar).hasQueued(name)).toBe(true)
    expect(await guard().guest()).toBe(true)
    expect(events.map((e) => e.constructor)).toEqual([CurrentDeviceLogout])
  })

  test('the Auth manager logs out other devices on the default guard, and says so when it can not', async () => {
    await createUser()
    const app = makeApp({ guards: { web: { driver: 'session', provider: 'users' }, api: { driver: 'token', provider: 'users' } } })
    app.instance(EncrypterToken, new Encrypter(randomBytes(32)))
    const { auth, guard, scope } = await request(app)
    await guard().attempt({ email: 'ann@example.com', password: 'secret' })

    await scope.run(() => auth.logoutOtherDevices('secret'))
    expect(events.at(-1)).toBeInstanceOf(OtherDeviceLogout)

    await scope.run(async () => {
      auth.shouldUse('api')
      await expect(auth.logoutOtherDevices('secret')).rejects.toThrow("The [api] guard can't log out other devices.")
    })
  })

  test('logout() forgets the session key and remember cookie, cycles the token and fires Logout', async () => {
    await createUser({ remember_token: 'a'.repeat(60) })
    const app = makeApp()
    const first = await request(app)
    await first.guard().loginUsingId(1)
    await first.session.save()
    const name = first.guard().getRecallerName()
    const second = await request(app, first.session.getId(), { headers: { cookie: `${name}=x` } })
    expect(await second.guard().check()).toBe(true)
    await second.guard().logout()
    expect(second.session.has(second.guard().getName())).toBe(false)
    expect(second.jar().queued()).toEqual([expect.objectContaining({ name, value: '' })])
    expect(db.rows('users')[0]!.remember_token).not.toBe('a'.repeat(60))
    expect(await second.guard().check()).toBe(false)
    expect(await second.guard().id()).toBeUndefined()
    expect(events.at(-1)).toBeInstanceOf(Logout)
  })

  test('once() and validate() never touch the session; loginUsingId() returns the user or false', async () => {
    await createUser()
    const { guard, session } = await request(makeApp())
    expect(await guard().validate({ email: 'ann@example.com', password: 'secret' })).toBe(true)
    expect(await guard().check()).toBe(false)
    expect(await guard().once({ email: 'ann@example.com', password: 'secret' })).toBe(true)
    expect(await guard().check()).toBe(true)
    expect(session.has(guard().getName())).toBe(false)
    expect(await guard().loginUsingId(999)).toBe(false)
    expect(await guard().loginUsingId(1)).toBeInstanceOf(User)
  })
})

describe('AuthManager', () => {
  test('resolves the default guard, caches guards per scope, and rejects unknown guards and drivers', async () => {
    const app = makeApp({ guards: { web: { driver: 'session', provider: 'users' }, odd: { driver: 'nope', provider: 'users' } } })
    const auth = app.make(AuthManager)
    const one = app.createScope()
    const two = app.createScope()
    const guard = one.run(() => auth.guard())
    expect(guard).toBeInstanceOf(SessionGuard)
    expect(one.run(() => auth.guard('web'))).toBe(guard)
    expect(two.run(() => auth.guard())).not.toBe(guard)
    expect(() => auth.guard('missing')).toThrow('Auth guard [missing] is not defined.')
    expect(() => auth.guard('odd')).toThrow('Auth driver [nope] for guard [odd] is not defined.')
  })

  test('concurrent requests never see each other\'s user', async () => {
    await createUser()
    await createUser({ email: 'bob@example.com', name: 'Bob' })
    const app = makeApp()
    const auth = app.make(AuthManager)
    const run = async (id: number) => {
      const { scope } = await request(app)
      return scope.run(async () => {
        await auth.loginUsingId(id)
        await sleep(5)
        const user = (await auth.user()) as User
        await sleep(5)
        return [user.getAttribute('name'), await auth.id()]
      })
    }
    expect(await Promise.all([run(1), run(2), run(1)])).toEqual([['Ann', 1], ['Bob', 2], ['Ann', 1]])
  })

  test('shouldUse() changes the default guard for the current scope only', async () => {
    const app = makeApp()
    const auth = app.make(AuthManager)
    const one = app.createScope()
    const two = app.createScope()
    one.run(() => auth.shouldUse('admin'))
    expect(one.run(() => auth.guard())).toBe(one.run(() => auth.guard('admin')))
    expect(two.run(() => auth.guard())).toBe(two.run(() => auth.guard('web')))
  })

  test('on the root container (CLI) the session guard is a guest instead of crashing', async () => {
    const app = makeApp()
    const auth = app.make(AuthManager)
    expect(await app.run(() => auth.check())).toBe(false)
    expect(await app.run(() => auth.id())).toBeUndefined()
  })

  test('installs the request user resolver: await request.user() asks the scope\'s guard, the default or a named one', async () => {
    await createUser()
    const app = makeApp()
    const { scope, req, auth } = await request(app)
    await scope.run(async () => {
      expect(await req.user()).toBeUndefined()
      await auth.loginUsingId(1)
      expect(((await req.user()) as User).getAttribute('name')).toBe('Ann')
      expect(await req.user('admin')).toBeUndefined()
    })
  })

  test('extend() adds guard drivers and provider() adds user provider drivers', async () => {
    const app = makeApp({
      guards: { web: { driver: 'session', provider: 'static' }, key: { driver: 'api-key' } },
      providers: { static: { driver: 'memory' } },
    })
    const auth = app.make(AuthManager)
    const ann = await createUser()
    auth.provider('memory', () => ({
      retrieveById: async (id) => (id === 1 ? ann : undefined),
      retrieveByToken: async () => undefined,
      updateRememberToken: async () => {},
      retrieveByCredentials: async () => ann,
      validateCredentials: async () => true,
    }))
    const custom = { check: async () => true } as unknown as Guard
    const seen: Array<{ name: string; config: Record<string, unknown> }> = []
    auth.extend('api-key', (name, config) => {
      seen.push({ name, config })
      return custom
    })
    const scope = app.createScope()
    expect(scope.run(() => auth.guard('key'))).toBe(custom)
    expect(seen).toEqual([{ name: 'key', config: { driver: 'api-key' } }])
    expect(await scope.run(() => (auth.guard() as SessionGuard).validate({ email: 'x' }))).toBe(true)
    await expect(scope.run(() => (auth.shouldUse('key'), auth.attempt({})))).rejects.toThrow(/not a stateful guard/)
  })

  test('createUserProvider() needs a defined provider with a model', () => {
    const app = makeApp({ providers: { users: { driver: 'eloquent' } } })
    const auth = app.make(AuthManager)
    expect(() => auth.createUserProvider()).toThrow('Authentication user provider [users] has no model: set auth.providers.users.model.')
    expect(() => auth.createUserProvider('admins')).toThrow('Authentication user provider [admins] is not defined.')
  })

  test('without a user model the guard is still built: a guest is nobody, and a lookup throws the missing model', async () => {
    const app = makeApp({ providers: { users: { driver: 'eloquent' } } })
    const { scope, req, auth } = await request(app)
    await scope.run(async () => {
      expect(await auth.user()).toBeUndefined()
      expect(await req.user()).toBeUndefined()
      await expect(auth.attempt({ email: 'ann@example.com', password: 'secret' })).rejects.toThrow(
        'Authentication user provider [users] has no model: set auth.providers.users.model.',
      )
    })
  })
})
