import { Live } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import ConfirmPassword from '../../../app/Live/Auth/ConfirmPassword'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

test('confirm password screen can be rendered', async () => {
  const user = await User.factory().create()

  ;(await t.actingAs(user).get('/confirm-password')).assertOk().assertSee('Confirm your password')
})

test('password can be confirmed', async () => {
  const user = await User.factory().create()

  ;(await t.actingAs(user).get('/settings/two-factor')).assertRedirect('/confirm-password')
  const component = await Live.test(ConfirmPassword)
  await component.set('password', 'password')
  await component.call('confirmPassword')

  component.assertHasNoErrors().assertRedirect('/settings/two-factor')
  expect(component.effects().redirectUsingNavigate).toBe(true)
  ;(await t.get('/settings/two-factor')).assertOk()
})

test('password is not confirmed with invalid password', async () => {
  const user = await User.factory().create()

  t.actingAs(user)
  const component = await Live.test(ConfirmPassword)
  await component.set('password', 'wrong-password')
  await component.call('confirmPassword')

  component.assertHasErrors('password').assertSee('The provided password is incorrect.').assertNoRedirect()
  ;(await t.get('/settings/two-factor')).assertRedirect('/confirm-password')
})

test('the seventh confirmation in a minute is refused', async () => {
  const user = await User.factory().create()

  t.actingAs(user)
  const component = await Live.test(ConfirmPassword)
  for (let attempt = 0; attempt < 6; attempt++) {
    await component.set('password', 'wrong-password')
    await component.call('confirmPassword')
    component.assertHasErrors('password')
  }

  await component.set('password', 'password')
  await component.call('confirmPassword')
  component.assertHasErrors('password').assertSee('Too many attempts. Please try again in')
})
