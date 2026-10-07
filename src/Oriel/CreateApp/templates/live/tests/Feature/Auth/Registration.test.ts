import { Live, Notification, VerifyEmail } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import Register from '../../../app/Live/Auth/Register'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

test('registration screen can be rendered', async () => {
  ;(await t.get('/register')).assertOk().assertSee('Create an account')
})

test('new users can register', async () => {
  const notifications = Notification.fake()

  const component = await Live.test(Register)
  await component.set({ name: 'Test User', email: 'test@example.com', password: 'password', password_confirmation: 'password' })
  await component.call('register')

  component.assertHasNoErrors().assertRedirect('/dashboard')
  expect(component.effects().redirectUsingNavigate).toBe(true)
  await t.assertAuthenticated()
  const user = await User.query().where('email', 'test@example.com').firstOrFail()
  notifications.assertSentTo(user, VerifyEmail)
  expect(user.hasVerifiedEmail()).toBe(false)
})

test('registration validates the form like Laravel (lowercase email, unique, confirmed, 8 characters)', async () => {
  await User.factory().create({ email: 'taken@example.com' })
  const component = await Live.test(Register)

  const attempt = async (fields: Record<string, string>, message: string) => {
    await component.set({ name: 'A', email: 'new@example.com', password: 'password', password_confirmation: 'password', ...fields })
    await component.call('register')
    component.assertNoRedirect().assertSee(message)
  }

  await attempt({ email: 'Upper@Example.com' }, 'The email field must be lowercase.')
  await attempt({ email: 'taken@example.com' }, 'The email has already been taken.')
  await attempt({ password: 'short', password_confirmation: 'short' }, 'The password field must be at least 8 characters.')
  await attempt({ password_confirmation: 'other' }, 'The password field confirmation does not match.')
  await t.assertGuest()
})
