import { Notification, VerifyEmail } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

test('registration screen can be rendered', async () => {
  const response = await t.get('/register')

  response.assertOk().assertInertia((page) => page.component('Auth/Register'))
})

test('new users can register', async () => {
  const notifications = Notification.fake()

  const response = await t.post('/register', {
    name: 'Test User',
    email: 'test@example.com',
    password: 'password',
    password_confirmation: 'password',
  })

  await t.assertAuthenticated()
  response.assertRedirect('/dashboard')
  const user = await User.query().where('email', 'test@example.com').firstOrFail()
  notifications.assertSentTo(user, VerifyEmail)
  expect(user.hasVerifiedEmail()).toBe(false)
})

test('registration validates the form like Laravel (lowercase email, unique, confirmed, 8 characters)', async () => {
  await User.factory().create({ email: 'taken@example.com' })

  ;(await t.post('/register', { name: 'A', email: 'Upper@Example.com', password: 'password', password_confirmation: 'password' })).assertSessionHasErrors({
    email: 'The email field must be lowercase.',
  })
  ;(await t.post('/register', { name: 'A', email: 'taken@example.com', password: 'password', password_confirmation: 'password' })).assertSessionHasErrors({
    email: 'The email has already been taken.',
  })
  ;(await t.post('/register', { name: 'A', email: 'new@example.com', password: 'short', password_confirmation: 'short' })).assertSessionHasErrors({
    password: 'The password field must be at least 8 characters.',
  })
  ;(await t.post('/register', { name: 'A', email: 'new@example.com', password: 'password', password_confirmation: 'other' })).assertSessionHasErrors({
    password: 'The password field confirmation does not match.',
  })
  await t.assertGuest()
})
