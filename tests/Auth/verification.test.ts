import { createHash, randomBytes } from 'node:crypto'
import {
  ConfigRepository,
  Encrypter as EncrypterToken,
  EventDispatcher,
  HttpRequest,
  NotificationDispatcher,
  UrlGenerator,
  type Notifiable,
  type Notification,
} from '@orieljs/contracts'
import { Container, inject } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Encrypter } from '@orieljs/encryption'
import {
  AuthorizationError,
  AuthServiceProvider,
  EmailVerificationRequest,
  Lockout,
  Registered,
  SendEmailVerificationNotification,
  sendEmailVerificationUsing,
  Verified,
  VerifyEmail,
  type VerifyEmailMail,
} from '@orieljs/auth'
import { Dispatcher } from '@orieljs/events'
import { Application } from '@orieljs/foundation'
import { BaseRouter, BaseUrlGenerator } from '@orieljs/routing'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { fakeRequest } from '../Routing/support'
import { createUser, resetDatabase, type User } from './support'

const sha1 = (value: string) => createHash('sha1').update(value).digest('hex')

beforeEach(() => resetDatabase())
afterEach(() => {
  VerifyEmail.createUrlUsing(undefined)
  VerifyEmail.toMailUsing(undefined)
  sendEmailVerificationUsing(undefined)
  Container.setInstance(undefined)
})

/** A container with a signing URL generator (the verification.verify route) and a recording notification dispatcher. */
function setup(config: Record<string, unknown> = {}) {
  const container = new Container()
  container.instance(ConfigRepository, new Repository({ app: { url: 'http://app.test' }, ...config }))
  container.instance(EncrypterToken, new Encrypter(randomBytes(32)))
  const router = new BaseRouter(container)
  router.get('/verify-email/{id}/{hash}', () => 'x').name('verification.verify')
  const url = new BaseUrlGenerator(router, container)
  container.instance(UrlGenerator, url)
  const sent: Array<[Notifiable, Notification]> = []
  container.instance(NotificationDispatcher, { send: async (to: Notifiable, n: Notification) => void sent.push([to, n]) } as unknown as NotificationDispatcher)
  return { container, url, sent }
}

/** Runs `fn` in a request scope for `href`, signed in as `user`, like the verify route's `auth` middleware leaves it. */
function asRequest<T>(container: Container, href: string, user: User | undefined, parameters: Record<string, string>, fn: () => T): T {
  const scope = container.createScope()
  const request = Object.assign(fakeRequest('GET', href), { user: () => user, route: (key?: string) => (key === undefined ? parameters : parameters[key]) })
  scope.instance(HttpRequest, request)
  return scope.run(fn)
}

describe('events', () => {
  test('Registered, Verified and Lockout carry the user or the request', async () => {
    const ann = await createUser()
    const request = fakeRequest('POST', 'http://app.test/login')
    expect(new Registered(ann).user).toBe(ann)
    expect(new Verified(ann).user).toBe(ann)
    expect(new Lockout(request).request).toBe(request)
  })
})

describe('VerifyEmail', () => {
  test("is Laravel's mail with a temporary signed link to verification.verify (id, sha1 of the email, 60 minutes)", async () => {
    const { container, url } = setup()
    const ann = await createUser({ email: 'ann@example.com' })
    const notification = new VerifyEmail()
    expect(notification.via()).toEqual(['mail'])
    const mail = container.run(() => notification.toMail(ann)) as VerifyEmailMail
    expect(mail).toEqual({
      subject: 'Verify Email Address',
      lines: ['Please click the button below to verify your email address.'],
      actionText: 'Verify Email Address',
      actionUrl: expect.stringMatching(new RegExp(`^http://app\\.test/verify-email/${String(ann.getKey())}/${sha1('ann@example.com')}\\?expires=\\d+&signature=[0-9a-f]{64}$`)),
      outroLines: ['If you did not create an account, no further action is required.'],
    })
    const expires = Number(new URL(mail.actionUrl).searchParams.get('expires'))
    expect(Math.abs(expires - (Math.floor(Date.now() / 1000) + 3600))).toBeLessThanOrEqual(1)
    expect(asRequest(container, mail.actionUrl, ann, {}, () => url.hasValidSignature(inject(HttpRequest)))).toBe(true)
  })

  test('auth.verification.expire sets the minutes; createUrlUsing() and toMailUsing() override', async () => {
    const { container } = setup({ auth: { verification: { expire: 5 } } })
    const ann = await createUser()
    const mail = container.run(() => new VerifyEmail().toMail(ann)) as VerifyEmailMail
    expect(Number(new URL(mail.actionUrl).searchParams.get('expires')) - Math.floor(Date.now() / 1000)).toBeLessThanOrEqual(300)
    VerifyEmail.createUrlUsing((user) => `https://spa.test/verify?email=${user.getEmailForVerification()}`)
    expect((new VerifyEmail().toMail(ann) as VerifyEmailMail).actionUrl).toBe('https://spa.test/verify?email=ann@example.com')
    VerifyEmail.toMailUsing((_user, link) => ({ custom: link }))
    expect(new VerifyEmail().toMail(ann)).toEqual({ custom: 'https://spa.test/verify?email=ann@example.com' })
  })

  test('sendEmailVerificationNotification() sends it by default; sendEmailVerificationUsing() still overrides', async () => {
    const { container, sent } = setup()
    const ann = await createUser({ email_verified_at: null })
    await container.run(() => ann.sendEmailVerificationNotification())
    expect(sent.map(([to, notification]) => [to, notification.constructor])).toEqual([[ann, VerifyEmail]])
    const custom: unknown[] = []
    sendEmailVerificationUsing(async (user) => void custom.push(user))
    await container.run(() => ann.sendEmailVerificationNotification())
    expect([sent.length, custom]).toEqual([1, [ann]])
  })
})

describe('the Registered listener', () => {
  async function app() {
    const application = new Application('/tmp/oriel-auth-verification')
    const { container: base, sent } = setup()
    application.instance(ConfigRepository, base.make(ConfigRepository))
    application.instance(EncrypterToken, base.make(EncrypterToken))
    application.instance(NotificationDispatcher, base.make(NotificationDispatcher))
    const router = new BaseRouter(application)
    router.get('/verify-email/{id}/{hash}', () => 'x').name('verification.verify')
    application.instance(UrlGenerator, new BaseUrlGenerator(router, application))
    application.instance(EventDispatcher, new Dispatcher(application))
    await application.register(AuthServiceProvider)
    await application.boot()
    return { application, sent }
  }

  test('AuthServiceProvider listens for Registered: an unverified user gets VerifyEmail, a verified one nothing', async () => {
    const { application, sent } = await app()
    const events = application.make(EventDispatcher)
    expect(events.hasListeners(Registered)).toBe(true)
    const unverified = await createUser({ email: 'new@example.com', email_verified_at: null })
    const verified = await createUser({ email: 'old@example.com', email_verified_at: new Date() })
    await application.run(() => events.dispatch(new Registered(unverified)))
    await application.run(() => events.dispatch(new Registered(verified)))
    expect(sent.map(([to, notification]) => [to, notification.constructor])).toEqual([[unverified, VerifyEmail]])
  })

  test('a user without MustVerifyEmail is left alone', async () => {
    const plain = { getAuthIdentifier: () => 1 } as never
    await expect(new SendEmailVerificationNotification().handle(new Registered(plain))).resolves.toBeUndefined()
  })
})

describe('EmailVerificationRequest', () => {
  test('authorizes when {id} is the signed-in user and {hash} the sha1 of their email; 403 otherwise', async () => {
    const { container } = setup()
    const ann = await createUser({ email: 'ann@example.com', email_verified_at: null })
    const id = String(ann.getKey())
    const visit = (user: User | undefined, parameters: Record<string, string>) =>
      asRequest(container, 'http://app.test/verify-email/x/y', user, parameters, () => EmailVerificationRequest.validate())
    await expect(visit(ann, { id, hash: sha1('ann@example.com') })).resolves.toEqual({})
    await expect(visit(ann, { id, hash: sha1('wrong-email') })).rejects.toBeInstanceOf(AuthorizationError)
    await expect(visit(ann, { id: `${id}0`, hash: sha1('ann@example.com') })).rejects.toMatchObject({ status: 403 })
    await expect(visit(undefined, { id, hash: sha1('ann@example.com') })).rejects.toBeInstanceOf(AuthorizationError)
  })

  test('fulfill() marks the email verified and fires Verified once', async () => {
    const { container } = setup()
    const fired: unknown[] = []
    container.instance(EventDispatcher, { dispatch: async (event: unknown) => (fired.push(event), []) } as unknown as EventDispatcher)
    const ann = await createUser({ email_verified_at: null })
    const fulfill = () => asRequest(container, 'http://app.test/verify-email/x/y', ann, {}, () => new EmailVerificationRequest().fulfill())
    await fulfill()
    await fulfill()
    expect(ann.hasVerifiedEmail()).toBe(true)
    expect(fired).toEqual([new Verified(ann)])
  })
})
