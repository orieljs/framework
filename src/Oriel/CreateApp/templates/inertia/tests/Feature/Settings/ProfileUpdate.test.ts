import { config } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

test('profile page is displayed', async () => {
  const user = await User.factory().create()

  const response = await t.actingAs(user).get('/settings/profile')

  response.assertOk().assertInertia((page) =>
    page
      .component('Settings/Profile')
      .where('mustVerifyEmail', true)
      .where('auth.user.email', user.email)
      .where('name', config('app.name'))
      .missing('auth.user.password'),
  )
})

test('/settings goes to the profile page', async () => {
  const user = await User.factory().create()

  ;(await t.actingAs(user).get('/settings')).assertRedirect('/settings/profile')
})

test('profile information can be updated', async () => {
  const user = await User.factory().create()

  const response = await t.actingAs(user).patch('/settings/profile', {
    name: 'Test User',
    email: 'test@example.com',
  })

  response.assertSessionHasNoErrors().assertRedirect('/settings/profile')

  await user.refresh()

  expect(user.name).toBe('Test User')
  expect(user.email).toBe('test@example.com')
  expect(user.email_verified_at).toBeNull()
})

test('email verification status is unchanged when the email address is unchanged', async () => {
  const user = await User.factory().create()

  const response = await t.actingAs(user).patch('/settings/profile', {
    name: 'Test User',
    email: user.email,
  })

  response.assertSessionHasNoErrors().assertRedirect('/settings/profile')

  expect((await user.refresh()).email_verified_at).not.toBeNull()
})

test('user can delete their account', async () => {
  const user = await User.factory().create()

  const response = await t.actingAs(user).delete('/settings/profile', {
    password: 'password',
  })

  response.assertSessionHasNoErrors().assertRedirect('/')

  await t.assertGuest()
  expect(await user.fresh()).toBeUndefined()
})

test('correct password must be provided to delete account', async () => {
  const user = await User.factory().create()

  const response = await t.actingAs(user).from('/settings/profile').delete('/settings/profile', {
    password: 'wrong-password',
  })

  response.assertSessionHasErrors({ password: 'The password is incorrect.' }).assertRedirect('/settings/profile')

  expect(await user.fresh()).not.toBeUndefined()
})
