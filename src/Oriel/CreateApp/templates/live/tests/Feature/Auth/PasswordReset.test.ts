import { Hash, Live, Notification, PropertyNotUpdatableError, ResetPassword as ResetPasswordNotification } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import ForgotPassword from '../../../app/Live/Auth/ForgotPassword'
import ResetPassword from '../../../app/Live/Auth/ResetPassword'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

/** Asks for a reset link for `user` from the forgot-password page and returns the token mailed to them. */
async function requestResetToken(user: User): Promise<string> {
  const notifications = Notification.fake()

  const component = await Live.test(ForgotPassword)
  await component.set('email', user.email)
  await component.call('sendPasswordResetLink')

  const [notification] = notifications.sent(user, ResetPasswordNotification)
  return notification!.token
}

/** The state a page's first Live component was rendered with (its o:snapshot attribute). */
function snapshotData(html: string): Record<string, unknown> {
  const attribute = /o:snapshot="([^"]*)"/.exec(html)?.[1] ?? '{}'
  const json = attribute.replace(/&quot;/g, '"').replace(/&#039;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
  return (JSON.parse(json) as { data: Record<string, unknown> }).data
}

test('reset password link screen can be rendered', async () => {
  ;(await t.get('/forgot-password')).assertOk().assertSee('Forgot password')
})

test('reset password link can be requested', async () => {
  const notifications = Notification.fake()
  const user = await User.factory().create()

  const component = await Live.test(ForgotPassword)
  await component.set('email', user.email)
  await component.call('sendPasswordResetLink')

  notifications.assertSentTo(user, ResetPasswordNotification)
  component.assertHasNoErrors().assertSee('A reset link will be sent if the account exists.')
})

test('an unknown email gets the same answer and no mail', async () => {
  const notifications = Notification.fake()

  const component = await Live.test(ForgotPassword)
  await component.set('email', 'nobody@example.com')
  await component.call('sendPasswordResetLink')

  notifications.assertNothingSent()
  component.assertHasNoErrors().assertSee('A reset link will be sent if the account exists.')
})

test('reset password screen can be rendered, with the email from the link', async () => {
  const user = await User.factory().create()
  const token = await requestResetToken(user)

  const response = await t.get(`/reset-password/${token}?email=${encodeURIComponent(user.email)}`)

  response.assertOk().assertSee('Reset password')
  expect(snapshotData(String(response.getContent()))).toMatchObject({ token, email: user.email })
})

test('password can be reset with valid token', async () => {
  const user = await User.factory().create()
  const token = await requestResetToken(user)

  const component = await Live.test(ResetPassword, { token })
  await component.set({ email: user.email, password: 'new-password', password_confirmation: 'new-password' })
  await component.call('resetPassword')

  component.assertHasNoErrors().assertRedirect('/login')
  expect(component.effects().redirectUsingNavigate).toBe(true)
  expect(await Hash.check('new-password', (await user.fresh())!.password)).toBe(true)
  ;(await t.get('/login')).assertSee('Your password has been reset.')
})

test('password can not be reset with an invalid token', async () => {
  const user = await User.factory().create()

  const component = await Live.test(ResetPassword, { token: 'invalid-token' })
  await component.set({ email: user.email, password: 'new-password', password_confirmation: 'new-password' })
  await component.call('resetPassword')

  component.assertHasErrors('email').assertNoRedirect().assertSee('This password reset token is invalid.')
})

test('an unknown email gets the same answer as an invalid token', async () => {
  const component = await Live.test(ResetPassword, { token: 'invalid-token' })
  await component.set({ email: 'nobody@example.com', password: 'new-password', password_confirmation: 'new-password' })
  await component.call('resetPassword')

  component.assertHasErrors('email').assertSee('This password reset token is invalid.')
})

test('the token can not be changed from the browser', async () => {
  const component = await Live.test(ResetPassword, { token: 'the-token' })

  await expect(component.set('token', 'another-token')).rejects.toThrow(PropertyNotUpdatableError)
  component.assertSet('token', 'the-token')
})
