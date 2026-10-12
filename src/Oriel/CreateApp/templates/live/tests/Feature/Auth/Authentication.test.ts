import { Event, Live, Lockout } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import Logout from '../../../app/Live/Actions/Logout'
import Login from '../../../app/Live/Auth/Login'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

test('login screen can be rendered', async () => {
  const response = await t.get('/login')

  response.assertOk().assertSee('Log in to your account').assertSee('<a class="link ml-auto" href="/forgot-password" o:navigate>Forgot password?</a>', false)
})

test('users can authenticate using the login screen', async () => {
  const user = await User.factory().create()

  const component = await Live.test(Login)
  await component.set({ email: user.email, password: 'password' })
  await component.call('login')

  component.assertHasNoErrors().assertRedirect('/dashboard')
  expect(component.effects().redirectUsingNavigate).toBe(true)
  await t.assertAuthenticated()
})

test('remember me stores a remember token, and leaving it unchecked does not', async () => {
  const remembered = await User.factory().create({ remember_token: null })
  const forgotten = await User.factory().create({ remember_token: null })

  const component = await Live.test(Login)
  await component.set({ email: remembered.email, password: 'password', remember: true })
  await component.call('login')
  component.assertHasNoErrors().assertRedirect('/dashboard')

  expect((await remembered.fresh())!.remember_token).not.toBeNull()

  await t.flushSession()
  const other = await Live.test(Login)
  await other.set({ email: forgotten.email, password: 'password' })
  await other.call('login')
  other.assertHasNoErrors().assertRedirect('/dashboard')

  expect((await forgotten.fresh())!.remember_token).toBeNull()
})

test('users can not authenticate with invalid password', async () => {
  const user = await User.factory().create()

  const component = await Live.test(Login)
  await component.set({ email: user.email, password: 'wrong-password' })
  await component.call('login')

  component.assertHasErrors('email').assertNoRedirect().assertSee('These credentials do not match our records.')
  await t.assertGuest()
})

test('the login form is validated', async () => {
  const component = await Live.test(Login)
  await component.set('email', 'not-an-email')
  await component.call('login')

  component.assertHasErrors(['email', 'password']).assertNoRedirect()
})

test('users are sent to the page they wanted after logging in', async () => {
  const user = await User.factory().create()

  ;(await t.get('/settings/profile')).assertRedirect('/login')

  const component = await Live.test(Login)
  await component.set({ email: user.email, password: 'password' })
  await component.call('login')

  component.assertRedirect('/settings/profile')
  expect(component.effects().redirectUsingNavigate).toBe(true)
})

test('five failed attempts lock the email out, whatever its case, and refuse even the right password', async () => {
  await User.factory().create({ email: 'ann@example.com' })
  const events = Event.fake([Lockout])

  const component = await Live.test(Login)
  for (const email of ['ann@example.com', 'Ann@example.com', 'ANN@EXAMPLE.COM', 'ann@Example.com', 'aNN@example.com']) {
    await component.set({ email, password: 'wrong-password' })
    await component.call('login')
    component.assertHasErrors('email').assertSee('These credentials do not match our records.')
  }

  await component.set({ email: 'ann@example.com', password: 'password' })
  await component.call('login')

  component.assertHasErrors('email').assertNoRedirect()
  expect(component.html()).toMatch(/Too many login attempts\. Please try again in \d+ seconds\./)
  await t.assertGuest()
  events.assertDispatched(Lockout)
})

test('users can logout', async () => {
  const user = await User.factory().create()

  t.actingAs(user)
  const component = await Live.test(Logout)
  await component.call('logout')

  component.assertRedirect('/')
  expect(component.effects().redirectUsingNavigate).toBeUndefined()
  await t.assertGuest()
})

test('logging out forgets the session and renews the CSRF token', async () => {
  const user = await User.factory().create()

  t.actingAs(user).withSession({ keepsake: 'kept', _token: 'old-token' })
  const component = await Live.test(Logout)
  await component.call('logout')

  const session = (await t.get('/login')).session()
  expect(session.get('keepsake')).toBeUndefined()
  expect(session.token()).not.toBe('old-token')
})

test('the user menu has a Log out button', async () => {
  const user = await User.factory().create()

  ;(await t.actingAs(user).get('/dashboard'))
    .assertOk()
    .assertSee('<details class="menu" data-menu="user">', false)
    .assertSee('o:click="logout">', false)
    .assertSee('Log out</button>', false)
})
