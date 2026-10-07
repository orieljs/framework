import { Hash } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

test('password page is displayed', async () => {
  const user = await User.factory().create()

  ;(await t.actingAs(user).get('/settings/password')).assertOk().assertInertia((page) => page.component('Settings/Password'))
})

test('password can be updated', async () => {
  const user = await User.factory().create()

  const response = await t.actingAs(user).from('/settings/password').put('/settings/password', {
    current_password: 'password',
    password: 'new-password',
    password_confirmation: 'new-password',
  })

  response.assertSessionHasNoErrors().assertRedirect('/settings/password')

  expect(await Hash.check('new-password', (await user.fresh())!.password)).toBe(true)
})

test('correct password must be provided to update password', async () => {
  const user = await User.factory().create()

  const response = await t.actingAs(user).from('/settings/password').put('/settings/password', {
    current_password: 'wrong-password',
    password: 'new-password',
    password_confirmation: 'new-password',
  })

  response.assertSessionHasErrors({ current_password: 'The password is incorrect.' }).assertRedirect('/settings/password')
})
