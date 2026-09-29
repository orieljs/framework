import { AuthFactory, ConfigRepository, DatabaseManager, Hasher, type Authenticatable, type Notification } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import { BcryptHasher } from '@orieljs/hashing'
import { AuthManager, DatabaseTokenRepository, EloquentUserProvider, PasswordBroker, PasswordBrokerManager, ResetPassword } from '@orieljs/auth'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { User, createUser, db, resetDatabase } from './support'

class NotifiableUser extends User {
  static override table = 'users'
  static sent: Notification[] = []
  async notify(notification: Notification) {
    NotifiableUser.sent.push(notification)
  }
}

const hasher = new BcryptHasher({ rounds: 4 })
let now: Date
const tokens = (throttle = 60) => new DatabaseTokenRepository(() => db, hasher, 'password_reset_tokens', 'app-key', 3600, throttle, () => now)
const broker = (throttle = 60) => new PasswordBroker(tokens(throttle), new EloquentUserProvider(hasher, NotifiableUser))

beforeEach(async () => {
  resetDatabase()
  NotifiableUser.sent = []
  now = new Date('2026-01-01T00:00:00Z')
  await createUser()
})
afterEach(() => Container.setInstance(undefined))

describe('sendResetLink', () => {
  test('stores a hashed token and notifies the user with the plain token', async () => {
    expect(await broker().sendResetLink({ email: 'ann@example.com' })).toBe('passwords.sent')
    const [notification] = NotifiableUser.sent as ResetPassword[]
    expect(notification).toBeInstanceOf(ResetPassword)
    expect(notification!.token).toMatch(/^[0-9a-f]{64}$/)
    const row = db.rows('password_reset_tokens')[0]!
    expect(row.email).toBe('ann@example.com')
    expect(row.token).not.toBe(notification!.token)
    expect(await hasher.check(notification!.token, String(row.token))).toBe(true)
  })

  test('an unknown user gives passwords.user; a second request within the throttle gives passwords.throttled', async () => {
    expect(await broker().sendResetLink({ email: 'nobody@example.com' })).toBe('passwords.user')
    expect(await broker().sendResetLink({ email: 'ann@example.com' })).toBe('passwords.sent')
    expect(await broker().sendResetLink({ email: 'ann@example.com' })).toBe('passwords.throttled')
    now = new Date(now.getTime() + 61_000)
    expect(await broker().sendResetLink({ email: 'ann@example.com' })).toBe('passwords.sent')
    expect(db.rows('password_reset_tokens')).toHaveLength(1)
  })

  test('a callback replaces the notification', async () => {
    const sent: Array<[Authenticatable, string]> = []
    await broker().sendResetLink({ email: 'ann@example.com' }, (user, token) => void sent.push([user, token]))
    expect(sent).toHaveLength(1)
    expect(NotifiableUser.sent).toEqual([])
  })
})

describe('reset', () => {
  async function tokenFor(email = 'ann@example.com') {
    let token = ''
    await broker().sendResetLink({ email }, (_user, plain) => void (token = plain))
    return token
  }

  test('a valid token runs the callback with the new password and is deleted', async () => {
    const token = await tokenFor()
    const calls: Array<[unknown, string]> = []
    const status = await broker().reset({ email: 'ann@example.com', token, password: 'new-secret' }, async (user, password) => {
      calls.push([user.getAuthIdentifier(), password])
    })
    expect(status).toBe('passwords.reset')
    expect(calls).toEqual([[1, 'new-secret']])
    expect(db.rows('password_reset_tokens')).toEqual([])
    expect(await broker().reset({ email: 'ann@example.com', token, password: 'x' }, async () => {})).toBe('passwords.token')
  })

  test('a wrong token, an expired token or an unknown user never runs the callback', async () => {
    const token = await tokenFor()
    let called = false
    const callback = async () => void (called = true)
    expect(await broker().reset({ email: 'ann@example.com', token: 'nope', password: 'x' }, callback)).toBe('passwords.token')
    expect(await broker().reset({ email: 'ann@example.com', password: 'x' }, callback)).toBe('passwords.token')
    expect(await broker().reset({ email: 'bob@example.com', token, password: 'x' }, callback)).toBe('passwords.user')
    now = new Date(now.getTime() + 3601_000)
    expect(await broker().reset({ email: 'ann@example.com', token, password: 'x' }, callback)).toBe('passwords.token')
    expect(called).toBe(false)
  })

  test('deleteExpired() removes old tokens only', async () => {
    await tokenFor()
    now = new Date(now.getTime() + 3601_000)
    await createUser({ email: 'bob@example.com' })
    await tokenFor('bob@example.com')
    await tokens().deleteExpired()
    expect(db.rows('password_reset_tokens').map((row) => row.email)).toEqual(['bob@example.com'])
  })

  test('users that are not CanResetPassword are rejected', async () => {
    const plain = { getAuthIdentifier: () => 1 } as unknown as Authenticatable
    const users = new EloquentUserProvider(hasher, NotifiableUser)
    users.retrieveByCredentials = async () => plain
    await expect(new PasswordBroker(tokens(), users).sendResetLink({ email: 'x' })).rejects.toThrow('User must implement CanResetPassword interface.')
  })
})

describe('created_at stored by Database (a zoneless UTC string)', () => {
  let zone: string | undefined
  beforeEach(() => {
    zone = process.env.TZ
    process.env.TZ = 'Asia/Kolkata'
  })
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ
    else process.env.TZ = zone
  })

  const storedAsUtcString = () => {
    const row = db.rows('password_reset_tokens')[0]!
    row.created_at = now.toISOString().slice(0, 19).replace('T', ' ')
  }

  test('a fresh token is valid and throttled east of UTC; an unreadable created_at counts as expired', async () => {
    expect(new Date('2026-01-01 00:00:00').getTime()).not.toBe(now.getTime())
    let token = ''
    await broker().sendResetLink({ email: 'ann@example.com' }, (_user, plain) => void (token = plain))
    storedAsUtcString()
    now = new Date(now.getTime() + 30_000)
    expect(await broker().sendResetLink({ email: 'ann@example.com' })).toBe('passwords.throttled')
    now = new Date(now.getTime() + 30 * 60_000)
    const user = await new EloquentUserProvider(hasher, NotifiableUser).retrieveByCredentials({ email: 'ann@example.com' })
    expect(await tokens().exists(user as unknown as NotifiableUser, token)).toBe(true)
    db.rows('password_reset_tokens')[0]!.created_at = 'garbage'
    expect(await tokens().exists(user as unknown as NotifiableUser, token)).toBe(false)
  })
})

describe('PasswordBrokerManager', () => {
  test('builds the default broker from config (provider, table, expire, throttle) and caches it', async () => {
    const app = new Application('/tmp/oriel-passwords-test')
    app.instance(
      ConfigRepository,
      new Repository({
        app: { key: `base64:${Buffer.alloc(32, 1).toString('base64')}` },
        auth: {
          defaults: { guard: 'web', passwords: 'users' },
          guards: { web: { driver: 'session', provider: 'users' } },
          providers: { users: { driver: 'eloquent', model: NotifiableUser } },
          passwords: { users: { provider: 'users', table: 'password_reset_tokens', expire: 60, throttle: 60 } },
        },
      }),
    )
    app.instance(Hasher, hasher)
    app.instance(DatabaseManager, db)
    app.singleton(AuthFactory, (c) => new AuthManager(c))
    const manager = new PasswordBrokerManager(app)
    expect(manager.broker()).toBe(manager.broker('users'))
    expect(await manager.broker().sendResetLink({ email: 'ann@example.com' })).toBe('passwords.sent')
    expect(await manager.broker().sendResetLink({ email: 'ann@example.com' })).toBe('passwords.throttled')
    expect(() => manager.broker('admins')).toThrow('Password resetter [admins] is not defined.')
  })
})
