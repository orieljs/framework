import { Live, totpCode } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { test } from 'vitest'
import Login from '../../../app/Live/Auth/Login'
import TwoFactorChallenge from '../../../app/Live/Auth/TwoFactorChallenge'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'
import { withAuthenticatorApp } from '../../TwoFactor'

const t = TestCase.boot({ uses: [RefreshDatabase] })

const INVALID_CODE = 'The provided two-factor authentication code was invalid.'
const INVALID_RECOVERY_CODE = 'The provided two-factor recovery code was invalid.'

async function logIn(user: User) {
  const component = await Live.test(Login)
  await component.set({ email: user.email, password: 'password' })
  await component.call('login')
  return component
}

test('a user without an app signs in with the password alone', async () => {
  const user = await User.factory().create()

  ;(await logIn(user)).assertHasNoErrors().assertRedirect('/dashboard')
  await t.assertAuthenticated()
})

test('a user with an app is sent to the challenge, still a guest', async () => {
  const user = await User.factory().create()
  await withAuthenticatorApp(user)

  ;(await logIn(user)).assertHasNoErrors().assertRedirect('/two-factor-challenge')

  await t.assertGuest()
  ;(await t.get('/two-factor-challenge')).assertOk().assertSee('Authentication code')
})

test('the challenge needs a pending login', async () => {
  ;(await t.get('/two-factor-challenge')).assertRedirect('/login')
})

test('a code from the app signs in, to the page that was asked for', async () => {
  const user = await User.factory().create()
  const { secret } = await withAuthenticatorApp(user)

  ;(await t.get('/settings/password')).assertRedirect('/login')
  await logIn(user)
  // The code that confirmed the app works once more: confirming doesn't spend its step, the challenge does.
  const component = await Live.test(TwoFactorChallenge)
  await component.set('code', totpCode(secret, Date.now()))
  await component.call('verify')

  component.assertHasNoErrors().assertRedirect('/settings/password')
  await t.assertAuthenticated()
})

test('a recovery code signs in once', async () => {
  const user = await User.factory().create()
  const { recoveryCodes } = await withAuthenticatorApp(user)

  await logIn(user)
  const first = await Live.test(TwoFactorChallenge)
  await first.call('toggle')
  first.assertSee('Recovery code')
  await first.set('recovery_code', recoveryCodes[0])
  await first.call('verify')
  first.assertHasNoErrors().assertRedirect('/dashboard')
  await t.assertAuthenticated()
  await t.flushSession()

  await logIn(user)
  const second = await Live.test(TwoFactorChallenge)
  await second.call('toggle')
  await second.set('recovery_code', recoveryCodes[0])
  await second.call('verify')
  second.assertHasErrors('recovery_code').assertSee(INVALID_RECOVERY_CODE).assertNoRedirect()
  await t.assertGuest()
})

test('a wrong code is refused; after five the next try goes to log in', async () => {
  const user = await User.factory().create()
  const { secret } = await withAuthenticatorApp(user)
  const right = totpCode(secret, Date.now())
  const wrong = right === '000000' ? '111111' : '000000'

  await logIn(user)
  const component = await Live.test(TwoFactorChallenge)
  for (let attempt = 0; attempt < 5; attempt++) {
    await component.set('code', wrong)
    await component.call('verify')
    component.assertHasErrors('code').assertSee(INVALID_CODE)
  }

  await component.set('code', right)
  await component.call('verify')
  component.assertRedirect('/login')
  await t.assertGuest()
})
