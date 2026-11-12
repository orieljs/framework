import { Hash, Live } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { test } from 'vitest'
import Login from '../../../app/Live/Auth/Login'
import Password from '../../../app/Live/Settings/Password'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

/** Through the real login page: actingAs() would put the user back on every request. */
async function signIn() {
  const user = await User.factory().create()

  const login = await Live.test(Login)
  await login.set({ email: user.email, password: 'password' })
  await login.call('login')
  login.assertRedirect('/dashboard')
  ;(await t.get('/dashboard')).assertOk()

  return user
}

test('a password changed elsewhere signs this session out', async () => {
  const user = await signIn()

  await user.forceFill({ password: await Hash.make('changed-elsewhere') }).save()

  ;(await t.get('/dashboard')).assertRedirect('/login')
  await t.assertGuest()
})

test('changing the password keeps this session signed in', async () => {
  await signIn()

  const component = await Live.test(Password)
  await component.set({ current_password: 'password', password: 'new-password', password_confirmation: 'new-password' })
  await component.call('updatePassword')
  component.assertHasNoErrors()

  ;(await t.get('/dashboard')).assertOk()
  await t.assertAuthenticated()
})
