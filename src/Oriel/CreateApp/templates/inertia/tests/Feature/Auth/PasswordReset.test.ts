import { Hash, Notification, ResetPassword } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

test('reset password link screen can be rendered', async () => {
  const response = await t.get('/forgot-password')

  response.assertOk().assertInertia((page) => page.component('Auth/ForgotPassword'))
})

test('reset password link can be requested', async () => {
  const notifications = Notification.fake()
  const user = await User.factory().create()

  const response = await t.from('/forgot-password').post('/forgot-password', { email: user.email })

  notifications.assertSentTo(user, ResetPassword)
  response.assertRedirect('/forgot-password').assertSessionHas('status', 'A reset link will be sent if the account exists.')
})

test('an unknown email gets the same answer and no mail', async () => {
  const notifications = Notification.fake()

  const response = await t.from('/forgot-password').post('/forgot-password', { email: 'nobody@example.com' })

  notifications.assertNothingSent()
  response.assertSessionHasNoErrors().assertSessionHas('status', 'A reset link will be sent if the account exists.')
})

test('reset password screen can be rendered', async () => {
  const notifications = Notification.fake()
  const user = await User.factory().create()

  await t.post('/forgot-password', { email: user.email })

  const [notification] = notifications.sent(user, ResetPassword)
  const response = await t.get(`/reset-password/${notification!.token}?email=${encodeURIComponent(user.email)}`)

  response
    .assertOk()
    .assertInertia((page) => page.component('Auth/ResetPassword').where('token', notification!.token).where('email', user.email))
})

test('password can be reset with valid token', async () => {
  const notifications = Notification.fake()
  const user = await User.factory().create()

  await t.post('/forgot-password', { email: user.email })

  const [notification] = notifications.sent(user, ResetPassword)
  const response = await t.post('/reset-password', {
    token: notification!.token,
    email: user.email,
    password: 'new-password',
    password_confirmation: 'new-password',
  })

  response.assertSessionHasNoErrors().assertRedirect('/login').assertSessionHas('status', 'Your password has been reset.')
  expect(await Hash.check('new-password', (await user.fresh())!.password)).toBe(true)
})

test('password can not be reset with an invalid token', async () => {
  const user = await User.factory().create()

  const response = await t.post('/reset-password', {
    token: 'invalid-token',
    email: user.email,
    password: 'new-password',
    password_confirmation: 'new-password',
  })

  response.assertSessionHasErrors({ email: 'This password reset token is invalid.' })
})

test('an unknown email gets the same answer as an invalid token', async () => {
  const response = await t.post('/reset-password', {
    token: 'invalid-token',
    email: 'nobody@example.com',
    password: 'new-password',
    password_confirmation: 'new-password',
  })

  response.assertSessionHasErrors({ email: 'This password reset token is invalid.' })
})
