import { Hash } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { test } from 'vitest'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

/** Through the real login page: actingAs() would put the user back on every request. */
async function signIn() {
  const user = await User.factory().create()

  ;(await t.post('/login', { email: user.email, password: 'password' })).assertRedirect('/dashboard')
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

  const response = await t.from('/settings/password').put('/settings/password', {
    current_password: 'password',
    password: 'new-password',
    password_confirmation: 'new-password',
  })
  response.assertSessionHasNoErrors()

  ;(await t.get('/dashboard')).assertOk()
  await t.assertAuthenticated()
})
