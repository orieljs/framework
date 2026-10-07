import { Event, Lockout } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { test } from 'vitest'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

test('login screen can be rendered', async () => {
  const response = await t.get('/login')

  response.assertOk().assertInertia((page) => page.component('Auth/Login').where('canResetPassword', true).missing('status'))
})

test('users can authenticate using the login screen', async () => {
  const user = await User.factory().create()

  const response = await t.post('/login', {
    email: user.email,
    password: 'password',
  })

  await t.assertAuthenticated()
  response.assertRedirect('/dashboard')
})

test('users can not authenticate with invalid password', async () => {
  const user = await User.factory().create()

  const response = await t.post('/login', {
    email: user.email,
    password: 'wrong-password',
  })

  await t.assertGuest()
  response.assertSessionHasErrors({ email: 'These credentials do not match our records.' })
})

test('the login form is validated', async () => {
  ;(await t.post('/login', { email: 'not-an-email' })).assertSessionHasErrors(['email', 'password'])
})

test('users are sent to the page they wanted after logging in', async () => {
  const user = await User.factory().create()

  ;(await t.get('/settings/profile')).assertRedirect('/login')
  ;(await t.post('/login', { email: user.email, password: 'password' })).assertRedirect('/settings/profile')
})

test('five failed attempts lock the email out, whatever its case, until the window passes', async () => {
  const user = await User.factory().create({ email: 'ann@example.com' })
  const events = Event.fake([Lockout])

  for (const email of ['ann@example.com', 'Ann@example.com', 'ANN@EXAMPLE.COM', 'ann@Example.com', 'aNN@example.com']) {
    ;(await t.post('/login', { email, password: 'wrong-password' })).assertSessionHasErrors({ email: 'These credentials do not match our records.' })
  }

  const response = await t.post('/login', { email: user.email, password: 'password' })

  await t.assertGuest()
  response.assertSessionHasErrors('email')
  const message = String(response.session().get<Record<string, Record<string, string[]>>>('errors')?.default?.email?.[0])
  if (!/^Too many login attempts\. Please try again in \d+ seconds\.$/.test(message)) throw new Error(`Unexpected message: ${message}`)
  events.assertDispatched(Lockout)
})

test('users can logout', async () => {
  const user = await User.factory().create()

  const response = await t.actingAs(user).post('/logout')

  await t.assertGuest()
  response.assertRedirect('/')
})
