import { createHash } from 'node:crypto'
import { ClassRegistry, ConfigRepository, DatabaseManager, Hasher, HttpRequest, type Container as ContainerContract } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import { BcryptHasher } from '@orieljs/hashing'
import {
  AuthManager,
  EloquentUserProvider,
  HasApiTokens,
  PERSONAL_ACCESS_TOKENS_MIGRATION,
  PersonalAccessToken,
  TokenGuard,
  TokenRepository,
  USERS_TABLE_MIGRATION,
  createToken,
  parseStoredDate,
  tokenableType,
} from '@orieljs/auth'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { fakeRequest } from '../Cookie/support'
import { Admin, User, db, resetDatabase } from './support'

class ApiUser extends HasApiTokens(User) {
  static override table = 'users'
}

beforeEach(resetDatabase)
afterEach(() => Container.setInstance(undefined))

/** Tokens record the model class, so they are created for the provider's model (ApiUser). */
const createApiUser = (attributes: Record<string, unknown> = {}) =>
  ApiUser.create({ name: 'Ann', email: 'ann@example.com', password: 'x', ...attributes })

const repository = (clock?: () => Date) => new TokenRepository(() => db, 'personal_access_tokens', clock)
const provider = new EloquentUserProvider(new BcryptHasher({ rounds: 4 }), ApiUser)

function guardFor(bearer: string | undefined, options: { expiration?: number | null; clock?: () => Date } = {}) {
  const scope = new Container().createScope()
  scope.instance(HttpRequest, fakeRequest({ headers: bearer === undefined ? {} : { authorization: `Bearer ${bearer}` } }))
  return new TokenGuard('token', provider, scope, repository(), options)
}

describe('TokenRepository', () => {
  test('create() stores only the SHA-256 of the secret and returns <id>|<secret> once', async () => {
    const ann = await createApiUser()
    const { accessToken, plainTextToken } = await repository().create(ann, 'cli', ['posts:read'])
    const [id, secret] = plainTextToken.split('|')
    expect(id).toBe('1')
    expect(secret).toMatch(/^[a-zA-Z0-9]{40}$/)
    const row = db.rows('personal_access_tokens')[0]!
    expect(row).toMatchObject({ id: 1, tokenable_type: 'ApiUser', tokenable_id: 1, name: 'cli', abilities: '["posts:read"]', last_used_at: null, expires_at: null })
    expect(row.token).toBe(createHash('sha256').update(secret!).digest('hex'))
    expect(JSON.stringify(db.rows('personal_access_tokens'))).not.toContain(secret)
    expect(accessToken).toBeInstanceOf(PersonalAccessToken)
    expect(accessToken.can('posts:read')).toBe(true)
    expect(accessToken.cant('posts:write')).toBe(true)
  })

  test('findToken() accepts <id>|<secret> or a bare secret and rejects a wrong secret or id', async () => {
    const ann = await createApiUser()
    const { plainTextToken } = await repository().create(ann, 'cli')
    const secret = plainTextToken.split('|')[1]!
    expect((await repository().findToken(plainTextToken))?.name).toBe('cli')
    expect((await repository().findToken(secret))?.id).toBe(1)
    expect(await repository().findToken(`1|${'x'.repeat(40)}`)).toBeUndefined()
    expect(await repository().findToken(`2|${secret}`)).toBeUndefined()
    expect(await repository().findToken('|')).toBeUndefined()
  })

  test('tokensFor(), delete() and revokeAll()', async () => {
    const ann = await createApiUser()
    const bob = await createApiUser({ email: 'bob@example.com' })
    await repository().create(ann, 'a')
    const { accessToken } = await repository().create(ann, 'b')
    await repository().create(bob, 'c')
    expect((await repository().tokensFor(ann)).map((t) => t.name)).toEqual(['a', 'b'])
    await accessToken.delete()
    expect((await repository().tokensFor(ann)).map((t) => t.name)).toEqual(['a'])
    expect(await repository().revokeAll(ann)).toBe(1)
    expect(db.rows('personal_access_tokens').map((row) => row.name)).toEqual(['c'])
  })

  test('tokenableType() prefers the ClassRegistry name', () => {
    const app = new Application('/tmp/oriel-token-test')
    app.make(ClassRegistry).register(User, 'App.Models.User')
    expect(app.run(() => tokenableType(new User()))).toBe('App.Models.User')
    expect(tokenableType(new Admin())).toBe('Admin')
  })
})

describe('TokenGuard', () => {
  test('authenticates a valid bearer token, records last_used_at and exposes the token', async () => {
    const ann = await createApiUser()
    const { plainTextToken } = await repository().create(ann, 'cli', ['posts:read'])
    const guard = guardFor(plainTextToken)
    const user = (await guard.user()) as ApiUser
    expect(user.getAuthIdentifier()).toBe(1)
    expect(await guard.check()).toBe(true)
    expect(await guard.id()).toBe(1)
    expect(guard.currentAccessToken()?.name).toBe('cli')
    expect(user.currentAccessToken()?.name).toBe('cli')
    expect(user.tokenCan('posts:read')).toBe(true)
    expect(user.tokenCant('posts:delete')).toBe(true)
    expect(db.rows('personal_access_tokens')[0]!.last_used_at).toBeInstanceOf(Date)
  })

  test('no header, a wrong secret or an unknown id authenticate nobody', async () => {
    const ann = await createApiUser()
    const { plainTextToken } = await repository().create(ann, 'cli')
    for (const bearer of [undefined, `1|${'x'.repeat(40)}`, `9${plainTextToken}`, '']) {
      const guard = guardFor(bearer)
      expect(await guard.user()).toBeUndefined()
      expect(await guard.guest()).toBe(true)
    }
  })

  test('expired tokens (expires_at, or the expiration minutes) authenticate nobody', async () => {
    const ann = await createApiUser()
    const past = await repository().create(ann, 'old', ['*'], new Date(Date.now() - 1000))
    expect(await guardFor(past.plainTextToken).user()).toBeUndefined()
    const future = await repository().create(ann, 'new', ['*'], new Date(Date.now() + 60_000))
    expect(await guardFor(future.plainTextToken).check()).toBe(true)
    const created = await repository(() => new Date(Date.now() - 11 * 60_000)).create(ann, 'aged')
    expect(await guardFor(created.plainTextToken, { expiration: 10 }).check()).toBe(false)
    expect(await guardFor(created.plainTextToken, { expiration: 20 }).check()).toBe(true)
    expect(await guardFor(created.plainTextToken, { expiration: null }).check()).toBe(true)
  })

  test('a token with an unreadable created_at is treated as expired only when expiration is set', async () => {
    const ann = await createApiUser()
    const { plainTextToken } = await repository().create(ann, 'cli')
    db.rows('personal_access_tokens')[0]!.created_at = 'not a date'
    expect(await guardFor(plainTextToken, { expiration: 10 }).check()).toBe(false)
    expect(await guardFor(plainTextToken, { expiration: null }).check()).toBe(true)
  })

  test('a token with an unreadable (but non-null) expires_at is treated as expired, regardless of expiration', async () => {
    const ann = await createApiUser()
    const { plainTextToken } = await repository().create(ann, 'cli')
    db.rows('personal_access_tokens')[0]!.expires_at = 'not a date'
    expect(await guardFor(plainTextToken).check()).toBe(false)
    expect(await guardFor(plainTextToken, { expiration: null }).check()).toBe(false)
  })

  test('a token that belongs to another model (same id) authenticates nobody', async () => {
    await createApiUser()
    const admin = await Admin.create({ email: 'root@example.com' })
    const { plainTextToken } = await repository().create(admin, 'admin')
    expect(await guardFor(plainTextToken).user()).toBeUndefined()
  })

  test('a token whose user was deleted authenticates nobody', async () => {
    const ann = await createApiUser()
    const { plainTextToken } = await repository().create(ann, 'cli')
    await ann.delete()
    expect(await guardFor(plainTextToken).check()).toBe(false)
  })

  test('validate({ token }) and setUser()', async () => {
    const ann = await createApiUser()
    const { plainTextToken } = await repository().create(ann, 'cli')
    const guard = guardFor(undefined)
    expect(await guard.validate({ token: plainTextToken })).toBe(true)
    expect(await guard.validate({ token: 'nope' })).toBe(false)
    expect(await guard.validate({})).toBe(false)
    expect(guard.hasUser()).toBe(false)
    guard.setUser(ann)
    expect(await guard.user()).toBe(ann)
  })
})

describe('timestamps stored by Database (zoneless UTC strings)', () => {
  let zone: string | undefined
  beforeEach(() => {
    zone = process.env.TZ
    process.env.TZ = 'Asia/Kolkata'
  })
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ
    else process.env.TZ = zone
  })

  test('parseStoredDate() reads them as UTC even east of UTC', () => {
    // Guard: in this zone a naive parse is 5.5 hours off, so the assertions below would catch it.
    expect(new Date('2026-09-25 04:30:00').getTime()).not.toBe(Date.UTC(2026, 8, 25, 4, 30))
    expect(parseStoredDate('2026-09-25 04:30:00')?.getTime()).toBe(Date.UTC(2026, 8, 25, 4, 30))
    expect(parseStoredDate('2026-09-25T04:30:00.250')?.getTime()).toBe(Date.UTC(2026, 8, 25, 4, 30, 0, 250))
    expect(parseStoredDate('2026-09-25T04:30:00+02:00')?.getTime()).toBe(Date.UTC(2026, 8, 25, 2, 30))
    expect(parseStoredDate(Date.UTC(2026, 0, 1))?.getTime()).toBe(Date.UTC(2026, 0, 1))
    const date = new Date()
    expect(parseStoredDate(date)).toBe(date)
    for (const empty of [null, undefined, '', 'not a date']) expect(parseStoredDate(empty)).toBeUndefined()
  })

  test('the token guard honours expires_at and created_at + expiration stored as strings', async () => {
    const ann = await createApiUser()
    const utc = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ')
    const now = Date.UTC(2026, 8, 25, 12, 0)
    const clock = () => new Date(now)
    const { plainTextToken } = await repository(clock).create(ann, 'cli')
    const row = db.rows('personal_access_tokens')[0]!
    row.created_at = utc(now - 5 * 60_000)
    row.expires_at = utc(now + 60 * 60_000)
    const guard = (expiration: number) => {
      const scope = new Container().createScope()
      scope.instance(HttpRequest, fakeRequest({ headers: { authorization: `Bearer ${plainTextToken}` } }))
      return new TokenGuard('token', provider, scope, repository(clock), { expiration, clock })
    }
    expect(await guard(10).check()).toBe(true)
    expect(await guard(4).check()).toBe(false)
    row.expires_at = utc(now - 60_000)
    expect(await guard(10).check()).toBe(false)
  })
})

describe('with the AuthManager', () => {
  function makeApp() {
    const app = new Application('/tmp/oriel-token-test')
    app.instance(
      ConfigRepository,
      new Repository({
        auth: {
          defaults: { guard: 'web' },
          guards: { web: { driver: 'session', provider: 'users' }, token: { driver: 'token', provider: 'users', expiration: null } },
          providers: { users: { driver: 'eloquent', model: ApiUser } },
        },
      }),
    )
    app.instance(Hasher, new BcryptHasher({ rounds: 4 }))
    app.instance(DatabaseManager, db)
    app.singleton(AuthManager, (c) => new AuthManager(c))
    return app
  }

  test('auth.guard("token") is a TokenGuard; await request.user("token") gives its user', async () => {
    const app = makeApp()
    const ann = await ApiUser.create({ name: 'Ann', email: 'ann@example.com', password: 'x' })
    const { plainTextToken } = await app.run(() => ann.createToken('cli'))
    const scope: ContainerContract = app.createScope()
    const request = fakeRequest({ headers: { authorization: `Bearer ${plainTextToken}` } })
    scope.instance(HttpRequest, request)
    const auth = app.make(AuthManager)
    await scope.run(async () => {
      const guard = auth.guard('token')
      expect(guard).toBeInstanceOf(TokenGuard)
      expect(await guard.check()).toBe(true)
      expect(((await request.user('token')) as ApiUser).getAttribute('email')).toBe('ann@example.com')
      expect((await ann.tokens()).map((t) => t.name)).toEqual(['cli'])
      expect((await createToken(ann, 'second')).plainTextToken).toMatch(/^2\|/)
    })
  })

  test('guard("token") accepts a numeric-string expiration (env() returns strings) and enforces it', async () => {
    const app = makeApp()
    app.make(ConfigRepository).set('auth.guards.token.expiration', '10')
    const ann = await ApiUser.create({ name: 'Ann', email: 'ann@example.com', password: 'x' })
    const { plainTextToken } = await app.run(() => ann.createToken('aged'))
    db.rows('personal_access_tokens')[0]!.created_at = new Date(Date.now() - 11 * 60_000)
    const scope: ContainerContract = app.createScope()
    scope.instance(HttpRequest, fakeRequest({ headers: { authorization: `Bearer ${plainTextToken}` } }))
    await scope.run(async () => {
      expect(await app.make(AuthManager).guard('token').check()).toBe(false)
    })
  })

  test('guard("token") throws a clear configuration error for a non-numeric expiration', async () => {
    const app = makeApp()
    app.make(ConfigRepository).set('auth.guards.token.expiration', 'soon')
    const scope: ContainerContract = app.createScope()
    expect(() => scope.run(() => app.make(AuthManager).guard('token'))).toThrow(
      'Auth guard [token]: [expiration] must be a number, got "soon".',
    )
  })
})

describe('migrations', () => {
  test('ship Laravel 11\'s users/password_reset_tokens/sessions and Sanctum\'s personal_access_tokens tables', () => {
    for (const table of ["'users'", "'password_reset_tokens'", "'sessions'"]) expect(USERS_TABLE_MIGRATION).toContain(`Schema.create(${table}`)
    expect(USERS_TABLE_MIGRATION).toContain("t.rememberToken()")
    expect(PERSONAL_ACCESS_TOKENS_MIGRATION).toContain("t.morphs('tokenable')")
    expect(PERSONAL_ACCESS_TOKENS_MIGRATION).toContain("t.string('token', 64).unique()")
  })
})
