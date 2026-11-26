import { Live, Notification, ThrottleRequestsError, VerifyEmail } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import VerifyEmailPrompt from '../../../app/Live/Auth/VerifyEmail'
import Profile from '../../../app/Live/Settings/Profile'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

test('email verification screen can be rendered', async () => {
  const user = await User.factory().unverified().create()

  ;(await t.actingAs(user).get('/verify-email')).assertOk().assertSee('Verify email').assertSee('Resend verification email')
})

test('a verified user is sent from the verification screen to the dashboard', async () => {
  const user = await User.factory().create()

  ;(await t.actingAs(user).get('/verify-email')).assertRedirect('/dashboard')
})

test('the dashboard needs a verified email', async () => {
  const user = await User.factory().unverified().create()

  ;(await t.actingAs(user).get('/dashboard')).assertRedirect('/verify-email')
})

test('a new verification link can be sent', async () => {
  const notifications = Notification.fake()
  const user = await User.factory().unverified().create()

  t.actingAs(user)
  const component = await Live.test(VerifyEmailPrompt)
  await component.call('sendVerification')

  notifications.assertSentTo(user, VerifyEmail)
  component.assertNoRedirect().assertSee('A new verification link has been sent to the email address you provided during registration.')
})

test('a verified user asking for a new link goes to the dashboard instead', async () => {
  const notifications = Notification.fake()
  const user = await User.factory().unverified().create()

  t.actingAs(user)
  const component = await Live.test(VerifyEmailPrompt)
  await user.markEmailAsVerified()
  await component.call('sendVerification')

  notifications.assertNothingSent()
  component.assertRedirect('/dashboard')
  expect(component.effects().redirectUsingNavigate).toBe(true)
})

test('the verification screen can log out', async () => {
  const user = await User.factory().unverified().create()

  t.actingAs(user)
  const component = await Live.test(VerifyEmailPrompt)
  await component.call('logout')

  component.assertRedirect('/')
  expect(component.effects().redirectUsingNavigate).toBeUndefined()
  await t.assertGuest()
})

test('a new verification link can be asked for six times a minute, from either page', async () => {
  const notifications = Notification.fake()
  const user = await User.factory().unverified().create()

  t.actingAs(user)
  const prompt = await Live.test(VerifyEmailPrompt)
  const profile = await Live.test(Profile)
  for (let ask = 0; ask < 3; ask++) {
    await prompt.call('sendVerification')
    await profile.call('resendVerificationNotification')
  }

  await expect(prompt.call('sendVerification')).rejects.toBeInstanceOf(ThrottleRequestsError)
  await expect(profile.call('resendVerificationNotification')).rejects.toBeInstanceOf(ThrottleRequestsError)
  notifications.assertSentTimes(VerifyEmail, 6)
})
