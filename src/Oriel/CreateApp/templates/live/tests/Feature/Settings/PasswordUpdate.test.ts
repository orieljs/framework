import { Hash, Live } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import Password from '../../../app/Live/Settings/Password'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

test('password page is displayed', async () => {
  const user = await User.factory().create()

  ;(await t.actingAs(user).get('/settings/password'))
    .assertOk()
    .assertSee('Update password')
    .assertSee('<a class="nav-link" href="/settings/profile" aria-current="true" o:navigate>Settings</a>', false)
    .assertSee('<a class="nav-link" href="/settings/password" aria-current="page" o:navigate>Password</a>', false)
})

test('password can be updated', async () => {
  const user = await User.factory().create()

  t.actingAs(user)
  const component = await Live.test(Password)
  await component.set({ current_password: 'password', password: 'new-password', password_confirmation: 'new-password' })
  await component.call('updatePassword')

  component.assertHasNoErrors().assertSet('current_password', '').assertSet('password', '').assertSee('Saved').assertDispatched('password-updated')

  expect(await Hash.check('new-password', (await user.fresh())!.password)).toBe(true)
})

test('correct password must be provided to update password', async () => {
  const user = await User.factory().create()

  t.actingAs(user)
  const component = await Live.test(Password)
  await component.set({ current_password: 'wrong-password', password: 'new-password', password_confirmation: 'new-password' })
  await component.call('updatePassword')

  component.assertHasErrors(['current_password']).assertSee('The password is incorrect.').assertSet('password', '').assertDontSee('Saved')

  expect(await Hash.check('password', (await user.fresh())!.password)).toBe(true)
})

test('the Password tab stays current after a Live update', async () => {
  const user = await User.factory().create()

  t.actingAs(user)
  const component = await Live.test(Password)
  await component.set({ current_password: 'wrong-password', password: 'new-password', password_confirmation: 'new-password' })
  await component.call('updatePassword')

  component
    .assertSeeHtml('<a class="nav-link" href="/settings/password" aria-current="page" o:navigate>Password</a>')
    .assertSeeHtml('<a class="nav-link" href="/settings/profile" o:navigate>Profile</a>')
})
