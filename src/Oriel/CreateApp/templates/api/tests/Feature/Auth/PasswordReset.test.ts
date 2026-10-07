import { Notification, ResetPassword } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

test('a reset link can be requested; the answer is the same for an unknown email', async () => {
  const notifications = Notification.fake()
  const user = await User.factory().create()
  const message = { status: 'A reset link will be sent if the account exists.' }

  ;(await t.post('/api/forgot-password', { email: user.email })).assertOk().assertExactJson(message)
  ;(await t.post('/api/forgot-password', { email: 'nobody@example.com' })).assertOk().assertExactJson(message)

  notifications.assertSentTo(user, ResetPassword)
  notifications.assertCount(1)
})

test("the reset mail links to the client's /reset-password/{token}?email= page", async () => {
  const notifications = Notification.fake()
  const user = await User.factory().create({ email: 'ann@example.com' })

  await t.post('/api/forgot-password', { email: user.email })

  const [notification] = notifications.sent(user, ResetPassword)
  const link = new URL(notification!.resetUrl(user))
  expect([link.pathname, link.searchParams.get('email')]).toEqual([`/reset-password/${notification!.token}`, 'ann@example.com'])
})

test('the password can be reset with the token; every token is revoked and the new password works', async () => {
  const notifications = Notification.fake()
  const user = await User.factory().create()
  const old = (await user.createToken('api')).plainTextToken

  await t.post('/api/forgot-password', { email: user.email })
  const [notification] = notifications.sent(user, ResetPassword)

  const response = await t.post('/api/reset-password', {
    token: notification!.token,
    email: user.email,
    password: 'new-password',
    password_confirmation: 'new-password',
  })

  response.assertOk().assertExactJson({ status: 'Your password has been reset.' })
  ;(await t.withToken(old).get('/api/user')).assertUnauthorized()
  ;(await t.post('/api/login', { email: user.email, password: 'new-password' })).assertOk()
})

test('an invalid token is a 422 on email', async () => {
  const user = await User.factory().create()

  const response = await t.post('/api/reset-password', {
    token: 'invalid-token',
    email: user.email,
    password: 'new-password',
    password_confirmation: 'new-password',
  })

  response.assertUnprocessable().assertJsonPath('errors.email.0', 'This password reset token is invalid.')
})

test('an unknown email gets the same answer as an invalid token', async () => {
  const response = await t.post('/api/reset-password', {
    token: 'invalid-token',
    email: 'nobody@example.com',
    password: 'new-password',
    password_confirmation: 'new-password',
  })

  response.assertUnprocessable().assertJsonPath('errors.email.0', 'This password reset token is invalid.')
})
