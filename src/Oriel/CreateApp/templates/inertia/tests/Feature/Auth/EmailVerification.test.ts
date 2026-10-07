import { Notification, VerifyEmail } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { test } from 'vitest'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

test('email verification screen can be rendered', async () => {
  const user = await User.factory().unverified().create()

  const response = await t.actingAs(user).get('/verify-email')

  response.assertOk().assertInertia((page) => page.component('Auth/VerifyEmail'))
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

  const response = await t.actingAs(user).from('/verify-email').post('/email/verification-notification')

  notifications.assertSentTo(user, VerifyEmail)
  response.assertRedirect('/verify-email').assertSessionHas('status', 'verification-link-sent')
  ;(await t.actingAs(user).get('/verify-email')).assertInertia((page) => page.component('Auth/VerifyEmail').where('status', 'verification-link-sent'))
})

test('sending verification links is throttled: six a minute', async () => {
  Notification.fake()
  const user = await User.factory().unverified().create()

  for (let i = 0; i < 6; i++) (await t.actingAs(user).post('/email/verification-notification')).assertRedirect()

  ;(await t.actingAs(user).post('/email/verification-notification')).assertTooManyRequests()
})
