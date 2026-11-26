import { RefreshDatabase } from '@orieljs/framework/testing'
import { test } from 'vitest'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

test('confirm password screen can be rendered', async () => {
  const user = await User.factory().create()

  const response = await t.actingAs(user).get('/confirm-password')

  response.assertOk().assertInertia((page) => page.component('Auth/ConfirmPassword'))
})

test('password can be confirmed', async () => {
  const user = await User.factory().create()

  ;(await t.actingAs(user).get('/settings/two-factor')).assertRedirect('/confirm-password')
  const response = await t.actingAs(user).post('/confirm-password', { password: 'password' })

  response.assertRedirect('/settings/two-factor').assertSessionHasNoErrors().assertSessionHas('auth.password_confirmed_at')
})

test('password is not confirmed with invalid password', async () => {
  const user = await User.factory().create()

  const response = await t.actingAs(user).post('/confirm-password', { password: 'wrong-password' })

  response.assertSessionHasErrors({ password: 'The provided password is incorrect.' }).assertSessionMissing('auth.password_confirmed_at')
})

test('the seventh try in a minute gets 429', async () => {
  const user = await User.factory().create()

  for (let attempt = 0; attempt < 6; attempt++) {
    ;(await t.actingAs(user).post('/confirm-password', { password: 'wrong-password' })).assertSessionHasErrors('password')
  }

  ;(await t.actingAs(user).post('/confirm-password', { password: 'password' })).assertStatus(429)
})
