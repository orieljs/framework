import { HttpResponse } from '@orieljs/support'
import { randomBytes } from 'node:crypto'
import {
  AuthFactory,
  ConfigRepository,
  CookieJar as CookieJarToken,
  Encrypter as EncrypterToken,
  EventDispatcher,
  Hasher,
  HttpRequest,
  Session,
  type Container as ContainerContract,
} from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { CookieJar } from '@orieljs/cookie'
import { Encrypter } from '@orieljs/encryption'
import { Application } from '@orieljs/foundation'
import { BcryptHasher } from '@orieljs/hashing'
import { ArraySessionHandler, Store } from '@orieljs/session'
import { AuthManager, AuthenticateSession, AuthenticationError, CurrentDeviceLogout, type SessionGuard } from '@orieljs/auth'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fakeRequest, type FakeRequestOptions } from '../Cookie/support'
import { SECRET_HASH, User, createUser, resetDatabase } from './support'

const KEY = randomBytes(32)
const HASH_KEY = 'password_hash_web'
let handler: ArraySessionHandler
let events: object[]

beforeEach(() => {
  resetDatabase()
  handler = new ArraySessionHandler(120)
  events = []
})
afterEach(() => Container.setInstance(undefined))

function makeApp(encrypter = new Encrypter(KEY)) {
  const app = new Application('/tmp/oriel-auth-session-test')
  app.instance(
    ConfigRepository,
    new Repository({
      auth: { defaults: { guard: 'web', provider: 'users' }, guards: { web: { driver: 'session', provider: 'users' } }, providers: { users: { driver: 'eloquent', model: User } } },
      http: { redirect_guests_to: '/login' },
    }),
  )
  app.instance(Hasher, new BcryptHasher({ rounds: 4 }))
  app.instance(EncrypterToken, encrypter)
  app.instance(EventDispatcher, { dispatch: async (event: object) => (events.push(event), []) } as unknown as EventDispatcher)
  app.scoped(CookieJarToken, () => new CookieJar())
  app.scoped(Session, () => new Store('oriel_session', handler))
  app.singleton(AuthManager, (c) => new AuthManager(c))
  app.singleton(AuthFactory, (c) => c.make(AuthManager))
  return app
}

/** One request through the middleware. `action` is what the route does, inside it. */
async function visit(
  app: Application,
  sessionId: string | undefined,
  options: FakeRequestOptions = {},
  action?: (guard: SessionGuard) => Promise<void>,
  start = true,
) {
  const scope: ContainerContract = app.createScope()
  const request = fakeRequest(options)
  scope.instance(HttpRequest, request)
  const session = scope.make(Session) as Store
  session.setId(sessionId)
  if (start) await session.start()
  const guard = () => scope.run(() => app.make(AuthManager).guard()) as SessionGuard
  const provider = guard().provider
  const lookups = vi.spyOn(provider, 'retrieveById')
  const recalls = vi.spyOn(provider, 'retrieveByToken')
  const run = () =>
    scope.run(() =>
      scope.make(AuthenticateSession).handle(request, async () => {
        await action?.(guard())
        return new HttpResponse('next')
      }),
    )
  return { scope, session, guard, run, lookups, recalls, jar: () => scope.make(CookieJarToken) as CookieJar }
}

/** A session signed in through the guard and saved, as it stands after a login request without the middleware. */
async function signedIn(app: Application): Promise<string> {
  const first = await visit(app, undefined)
  await first.scope.run(() => first.guard().attempt({ email: 'ann@example.com', password: 'secret' }))
  await first.session.save()
  return first.session.getId()
}

const withCookie = (name: string, value: string): FakeRequestOptions => ({ headers: { cookie: `${name}=${encodeURIComponent(value)}` } })

const changePassword = async (hash: string) => {
  const user = (await User.find(1))!
  user.setAttribute('password', hash)
  await user.save()
}

test('a session without a stored hash stores one and carries on', async () => {
  await createUser()
  const app = makeApp()
  const id = await signedIn(app)

  const page = await visit(app, id)
  expect(page.session.has(HASH_KEY)).toBe(false)
  const response = await page.run()

  expect(await response.text()).toBe('next')
  expect(page.session.has(HASH_KEY)).toBe(true)
  expect(page.guard().hasUser()).toBe(true)
})

test('a session whose password changed elsewhere is signed out', async () => {
  await createUser({ remember_token: 'kept' })
  const app = makeApp()
  const id = await signedIn(app)
  const before = await visit(app, id)
  await before.run()
  await before.session.save()
  await changePassword('$2y$04$changed.elsewhere')
  const page = await visit(app, id)

  const error = await page.run().catch((caught: unknown) => caught)

  expect(error).toBeInstanceOf(AuthenticationError)
  expect(error).toMatchObject({ redirectTo: '/login', guards: ['web'] })
  expect(page.session.has(page.guard().getName())).toBe(false)
  expect(page.session.has(HASH_KEY)).toBe(false)
  expect(page.guard().hasUser()).toBe(false)
  expect(await page.guard().guest()).toBe(true)
  // Signing out here must not sign out the device that changed the password, if it was remembered.
  expect((await User.find(1))!.getRememberToken()).toBe('kept')
  expect(events.at(-1)).toBeInstanceOf(CurrentDeviceLogout)
})

test('a session signed out by a changed password gets a 401 when it expects JSON', async () => {
  await createUser()
  const app = makeApp()
  const id = await signedIn(app)
  const before = await visit(app, id)
  await before.run()
  await before.session.save()
  await changePassword('$2y$04$changed.elsewhere')

  const page = await visit(app, id, { headers: { accept: 'application/json' } })
  const error = await page.run().catch((caught: unknown) => caught)

  expect(error).toBeInstanceOf(AuthenticationError)
  expect((error as AuthenticationError).redirectTo).toBeUndefined()
})

test('the request that changes the password stays signed in and stores the new hash', async () => {
  await createUser()
  const app = makeApp()
  const id = await signedIn(app)
  const before = await visit(app, id)
  await before.run()
  await before.session.save()
  const stored = before.session.get(HASH_KEY)

  const change = await visit(app, id, {}, async (guard) => {
    const user = (await guard.user()) as User
    user.setAttribute('password', '$2y$04$changed.here')
    await user.save()
  })
  await change.run()
  await change.session.save()

  expect(change.session.get(HASH_KEY)).not.toBe(stored)
  const next = await visit(app, id)
  expect(await (await next.run()).text()).toBe('next')
  expect(next.guard().hasUser()).toBe(true)
})

test('logging in stores the hash in the same request', async () => {
  await createUser()
  const app = makeApp()
  const page = await visit(app, undefined, {}, async (guard) => {
    await guard.attempt({ email: 'ann@example.com', password: 'secret' })
  })

  await page.run()

  expect(page.session.has(HASH_KEY)).toBe(true)
})

test('a remembered login whose cookie carries an old password hash is signed out', async () => {
  await createUser({ remember_token: 'tok' })
  const app = makeApp()
  const name = (await visit(app, undefined)).guard().getRecallerName()

  const page = await visit(app, undefined, withCookie(name, `1|tok|$2y$04$an.old.hash`))
  const error = await page.run().catch((caught: unknown) => caught)

  expect(error).toBeInstanceOf(AuthenticationError)
  expect(page.guard().hasUser()).toBe(false)
  expect(page.session.has(page.guard().getName())).toBe(false)
})

test('a remember cookie issued before the upgrade still signs in', async () => {
  await createUser({ remember_token: 'tok' })
  const app = makeApp()
  const name = (await visit(app, undefined)).guard().getRecallerName()

  const page = await visit(app, undefined, withCookie(name, `1|tok|${SECRET_HASH}`))
  const response = await page.run()

  expect(await response.text()).toBe('next')
  expect(page.guard().hasUser()).toBe(true)
  expect(page.session.has(HASH_KEY)).toBe(true)
})

test('changing the password re-issues the remember cookie of the device that changed it', async () => {
  await createUser({ remember_token: 'tok' })
  const app = makeApp()
  const id = await signedIn(app)
  const name = (await visit(app, undefined)).guard().getRecallerName()
  const change = await visit(app, id, withCookie(name, `1|tok|${SECRET_HASH}`), async (guard) => {
    const user = (await guard.user()) as User
    user.setAttribute('password', '$2y$04$changed.here')
    await user.save()
  })

  await change.run()

  expect(change.jar().queuedCookie(name)?.value).toBe('1|tok|$2y$04$changed.here')
})

test('signing in as someone else never re-issues the remember cookie for them', async () => {
  await createUser({ remember_token: 'tok' })
  await createUser({ email: 'bo@example.com', remember_token: 'bo-token', password: '$2y$04$bo.has.another.password.hash' })
  const app = makeApp()
  const name = (await visit(app, undefined)).guard().getRecallerName()
  const page = await visit(app, undefined, withCookie(name, `1|tok|${SECRET_HASH}`), async (guard) => {
    await guard.user()
    await guard.login((await User.find(2))!)
  })

  await page.run()

  expect(page.jar().queuedCookie(name)?.value ?? '').not.toMatch(/^2\|/)
})

test('a hash stored under a previous key still matches', async () => {
  await createUser()
  const oldKey = randomBytes(32)
  const before = makeApp(new Encrypter(oldKey))
  const id = await signedIn(before)
  const earlier = await visit(before, id)
  await earlier.run()
  await earlier.session.save()
  const stored = earlier.session.get(HASH_KEY)

  const rotated = makeApp(new Encrypter(KEY).previousKeys([oldKey]))
  const page = await visit(rotated, id)
  const response = await page.run()

  expect(await response.text()).toBe('next')
  expect(page.guard().hasUser()).toBe(true)
  expect(page.session.get(HASH_KEY)).not.toBe(stored)
})

test('guests, users without a password and requests without a session pass through untouched', async () => {
  await createUser({ password: '', remember_token: 'tok' })
  const app = makeApp()

  const guest = await visit(app, undefined)
  expect(await (await guest.run()).text()).toBe('next')
  expect(guest.session.has(HASH_KEY)).toBe(false)
  expect(guest.lookups).not.toHaveBeenCalled()

  const noPassword = await visit(app, undefined, {}, async (guard) => {
    await guard.loginUsingId(1)
  })
  await noPassword.run()
  expect(noPassword.session.has(HASH_KEY)).toBe(false)

  const name = guest.guard().getRecallerName()
  const cached = await visit(app, undefined, withCookie(name, '1|tok|whatever'), undefined, false)
  expect(await (await cached.run()).text()).toBe('next')
  expect(cached.recalls).not.toHaveBeenCalled()
})

test('the session holds a keyed hash, not the password hash', async () => {
  await createUser()
  const app = makeApp()
  const page = await visit(app, await signedIn(app))

  await page.run()

  const stored = page.session.get<string>(HASH_KEY)
  expect(stored).not.toBe(SECRET_HASH)
  expect(stored).toMatch(/^[0-9a-f]{64}$/)
})
