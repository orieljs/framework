import { NotificationDispatcher, UrlGenerator, type Notifiable, type Notification } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import {
  AuthenticationError,
  AuthorizationError,
  EloquentUserProvider,
  ResetPassword,
  sendEmailVerificationUsing,
  type ResetPasswordMail,
} from '@orieljs/auth'
import { BcryptHasher } from '@orieljs/hashing'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { SECRET_HASH, User, createUser, db, resetDatabase } from './support'

beforeEach(resetDatabase)
afterEach(() => {
  ResetPassword.createUrlUsing(undefined)
  ResetPassword.toMailUsing(undefined)
  sendEmailVerificationUsing(undefined)
})

const provider = () => new EloquentUserProvider(new BcryptHasher({ rounds: 4 }), User)

describe('EloquentUserProvider', () => {
  test('retrieveById() finds the model, or undefined', async () => {
    const ann = await createUser()
    expect((await provider().retrieveById(ann.getKey()))?.getAuthIdentifier()).toBe(ann.getKey())
    expect(await provider().retrieveById(999)).toBeUndefined()
  })

  test('retrieveByCredentials() queries every non-password credential, supports arrays and never uses the password', async () => {
    await createUser()
    await createUser({ email: 'bob@example.com', name: 'Bob', active: false })
    const found = await provider().retrieveByCredentials({ email: 'bob@example.com', password: 'secret' })
    expect(found).toBeInstanceOf(User)
    expect((found as User).getAttribute('name')).toBe('Bob')
    expect(await provider().retrieveByCredentials({ email: ['nobody@x.test', 'ann@example.com'] })).toBeInstanceOf(User)
    expect(await provider().retrieveByCredentials({ email: 'bob@example.com', active: true })).toBeUndefined()
    expect(await provider().retrieveByCredentials({ password: 'secret' })).toBeUndefined()
    expect(await provider().retrieveByCredentials({ password_confirmation: 'secret' })).toBeUndefined()
  })

  test('validateCredentials() checks the password with the hasher', async () => {
    const ann = await createUser()
    expect(await provider().validateCredentials(ann, { email: 'ann@example.com', password: 'secret' })).toBe(true)
    expect(await provider().validateCredentials(ann, { password: 'wrong' })).toBe(false)
    expect(await provider().validateCredentials(ann, { email: 'ann@example.com' })).toBe(false)
  })

  test('remember tokens: updateRememberToken() saves without timestamps; retrieveByToken() compares safely', async () => {
    const ann = await createUser()
    await provider().updateRememberToken(ann, 'token-123')
    expect(ann.timestamps).toBe(true)
    expect(db.rows('users')[0]!.remember_token).toBe('token-123')
    expect((await provider().retrieveByToken(ann.getKey(), 'token-123'))?.getAuthIdentifier()).toBe(ann.getKey())
    expect(await provider().retrieveByToken(ann.getKey(), 'token-124')).toBeUndefined()
    expect(await provider().retrieveByToken(999, 'token-123')).toBeUndefined()
    const bob = await createUser({ email: 'bob@example.com' })
    expect(await provider().retrieveByToken(bob.getKey(), '')).toBeUndefined()
  })

  test('rehashPasswordIfRequired() rehashes only when the hasher settings changed (or forced)', async () => {
    const ann = await createUser()
    const cost4 = new EloquentUserProvider(new BcryptHasher({ rounds: 4 }), User)
    await cost4.rehashPasswordIfRequired(ann, { password: 'secret' })
    expect(ann.getAuthPassword()).toBe(SECRET_HASH)
    const cost5 = new EloquentUserProvider(new BcryptHasher({ rounds: 5 }), User)
    await cost5.rehashPasswordIfRequired(ann, { password: 'secret' })
    expect(ann.getAuthPassword()).toMatch(/^\$2y\$05\$/)
    expect(db.rows('users')[0]!.password).toBe(ann.getAuthPassword())
    await cost5.rehashPasswordIfRequired(ann, { password: 'secret' }, true)
    expect(await cost5.validateCredentials(ann, { password: 'secret' })).toBe(true)
  })
})

describe('AuthenticatableModel', () => {
  test('implements Authenticatable over the model columns', async () => {
    const ann = await createUser({ remember_token: '' })
    expect(ann.getAuthIdentifierName()).toBe('id')
    expect(ann.getAuthIdentifier()).toBe(1)
    expect(ann.getAuthPassword()).toBe(SECRET_HASH)
    expect(ann.getAuthPasswordName()).toBe('password')
    expect(ann.getRememberToken()).toBeUndefined()
    ann.setRememberToken('abc')
    expect(ann.getRememberToken()).toBe('abc')
    expect(ann.getRememberTokenName()).toBe('remember_token')
    expect(ann.getEmailForPasswordReset()).toBe('ann@example.com')
  })

  test('implements MustVerifyEmail over email_verified_at', async () => {
    const ann = await createUser({ email_verified_at: null })
    expect(ann.hasVerifiedEmail()).toBe(false)
    expect(await ann.markEmailAsVerified()).toBe(true)
    expect(ann.hasVerifiedEmail()).toBe(true)
    expect(db.rows('users')[0]!.email_verified_at).toBeInstanceOf(Date)
    expect(ann.getEmailForVerification()).toBe('ann@example.com')
    // By default it sends VerifyEmail through notify(); this fake model has none and no dispatcher is bound.
    await expect(ann.sendEmailVerificationNotification()).rejects.toThrow(/notify\(\)/)
    const sent: unknown[] = []
    sendEmailVerificationUsing(async (user) => void sent.push(user))
    await ann.sendEmailVerificationNotification()
    expect(sent).toEqual([ann])
  })

  test('sendPasswordResetNotification() uses notify() when the model has it, else the NotificationDispatcher', async () => {
    class NotifiableUser extends User {
      sent: Notification[] = []
      async notify(notification: Notification) {
        this.sent.push(notification)
      }
    }
    const notifiable = new NotifiableUser()
    await notifiable.sendPasswordResetNotification('tok')
    expect(notifiable.sent).toEqual([new ResetPassword('tok')])

    const ann = await createUser()
    await expect(ann.sendPasswordResetNotification('tok')).rejects.toThrow(/notify\(\)/)
    const container = new Container()
    const dispatched: unknown[] = []
    container.instance(NotificationDispatcher, { send: async (n: Notifiable, x: Notification) => void dispatched.push([n, x]) } as unknown as NotificationDispatcher)
    await container.run(() => ann.sendPasswordResetNotification('tok'))
    expect(dispatched).toEqual([[ann, new ResetPassword('tok')]])
  })
})

describe('ResetPassword notification', () => {
  test('sends Laravel\'s reset mail by mail, with the reset route URL when the route exists', async () => {
    const ann = await createUser()
    const container = new Container()
    container.instance(UrlGenerator, {
      hasRoute: (name: string) => name === 'password.reset',
      route: (_name: string, parameters: { token: string; email: string }) => `http://app.test/reset-password/${parameters.token}?email=${parameters.email}`,
    } as unknown as UrlGenerator)
    const notification = new ResetPassword('tok123')
    expect(notification.via()).toEqual(['mail'])
    const mail = container.run(() => notification.toMail(ann)) as ResetPasswordMail
    expect(mail).toEqual({
      subject: 'Reset Password Notification',
      lines: ['You are receiving this email because we received a password reset request for your account.'],
      actionText: 'Reset Password',
      actionUrl: 'http://app.test/reset-password/tok123?email=ann@example.com',
      outroLines: ['This password reset link will expire in 60 minutes.', 'If you did not request a password reset, no further action is required.'],
    })
  })

  test('falls back to /reset-password/{token}; createUrlUsing() and toMailUsing() override', async () => {
    const ann = await createUser()
    expect(new ResetPassword('a/b').resetUrl(ann)).toBe('/reset-password/a%2Fb?email=ann%40example.com')
    const container = new Container()
    container.instance(UrlGenerator, {
      hasRoute: () => false,
      to: (path: string, query: { email: string }) => `http://app.test${path}?email=${query.email}`,
    } as unknown as UrlGenerator)
    expect(container.run(() => new ResetPassword('a/b').resetUrl(ann))).toBe('http://app.test/reset-password/a%2Fb?email=ann@example.com')
    ResetPassword.createUrlUsing((user, token) => `https://spa.test/reset?token=${token}&email=${user.getEmailForPasswordReset()}`)
    expect((new ResetPassword('t').toMail(ann) as ResetPasswordMail).actionUrl).toBe('https://spa.test/reset?token=t&email=ann@example.com')
    ResetPassword.toMailUsing((_user, token) => ({ custom: token }))
    expect(new ResetPassword('t').toMail(ann)).toEqual({ custom: 't' })
  })
})

describe('errors', () => {
  test('AuthenticationError is a 401 Authentication error with guards and an optional redirect', () => {
    const error = new AuthenticationError(undefined, ['web'], '/login')
    expect(error).toMatchObject({ kind: 'Authentication', status: 401, message: 'Unauthenticated.', guards: ['web'], redirectTo: '/login' })
    expect(new AuthenticationError().redirectTo).toBeUndefined()
  })

  test('AuthorizationError is a 403 Authorization error by default, with an optional status', () => {
    expect(new AuthorizationError()).toMatchObject({ kind: 'Authorization', status: 403, message: 'This action is unauthorized.' })
    expect(new AuthorizationError('Not yours.', 404)).toMatchObject({ status: 404, message: 'Not yours.' })
  })
})
