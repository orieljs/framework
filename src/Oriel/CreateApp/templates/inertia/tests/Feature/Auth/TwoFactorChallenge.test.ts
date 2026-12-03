import { totpCode } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { test } from 'vitest'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'
import { withAuthenticatorApp } from '../../TwoFactor'

const t = TestCase.boot({ uses: [RefreshDatabase] })

const INVALID_CODE = 'The provided two-factor authentication code was invalid.'
const INVALID_RECOVERY_CODE = 'The provided two-factor recovery code was invalid.'

test('a user without an app signs in with the password alone', async () => {
  const user = await User.factory().create()

  const response = await t.post('/login', { email: user.email, password: 'password' })

  await t.assertAuthenticated()
  response.assertRedirect('/dashboard')
})

test('a user with an app is sent to the challenge, still a guest', async () => {
  const user = await User.factory().create()
  await withAuthenticatorApp(user)

  ;(await t.post('/login', { email: user.email, password: 'password' })).assertRedirect('/two-factor-challenge')

  await t.assertGuest()
  ;(await t.get('/two-factor-challenge')).assertOk().assertInertia((page) => page.component('Auth/TwoFactorChallenge'))
})

test('the challenge needs a pending login', async () => {
  ;(await t.get('/two-factor-challenge')).assertRedirect('/login')
  ;(await t.post('/two-factor-challenge', { code: '123456' })).assertRedirect('/login')
})

test('a code from the app signs in, to the page that was asked for', async () => {
  const user = await User.factory().create()
  const { secret } = await withAuthenticatorApp(user)

  ;(await t.get('/settings/password')).assertRedirect('/login')
  await t.post('/login', { email: user.email, password: 'password' })
  // The code that confirmed the app is spent, as in Fortify: the app's next one signs in.
  t.travel(30).seconds()
  const response = await t.post('/two-factor-challenge', { code: totpCode(secret, Date.now()) })

  await t.assertAuthenticated()
  response.assertRedirect('/settings/password')
})

test('a recovery code signs in once', async () => {
  const user = await User.factory().create()
  const { recoveryCodes } = await withAuthenticatorApp(user)

  await t.post('/login', { email: user.email, password: 'password' })
  ;(await t.post('/two-factor-challenge', { recovery_code: recoveryCodes[0] })).assertRedirect('/dashboard')
  await t.assertAuthenticated()
  await t.post('/logout')

  await t.post('/login', { email: user.email, password: 'password' })
  ;(await t.post('/two-factor-challenge', { recovery_code: recoveryCodes[0] })).assertSessionHasErrors({ recovery_code: INVALID_RECOVERY_CODE })
  await t.assertGuest()
})

test('a wrong code is refused; after five the challenge sends the next try to log in', async () => {
  const user = await User.factory().create()
  const { secret } = await withAuthenticatorApp(user)
  const right = totpCode(secret, Date.now())
  const wrong = right === '000000' ? '111111' : '000000'

  await t.post('/login', { email: user.email, password: 'password' })
  for (let attempt = 0; attempt < 5; attempt++) {
    ;(await t.post('/two-factor-challenge', { code: wrong })).assertSessionHasErrors({ code: INVALID_CODE })
  }

  // Each wrong code goes back to the challenge page, which now sends the browser to log in again.
  ;(await t.get('/two-factor-challenge')).assertRedirect('/login')
  await t.post('/two-factor-challenge', { code: right })
  await t.assertGuest()
})

test('when the pending login ends, logging in again lands on the page that was asked for', async () => {
  const user = await User.factory().create()
  const { secret } = await withAuthenticatorApp(user)

  ;(await t.get('/settings/password')).assertRedirect('/login')
  await t.post('/login', { email: user.email, password: 'password' })
  t.travel(11).minutes()
  ;(await t.get('/two-factor-challenge')).assertRedirect('/login')

  await t.post('/login', { email: user.email, password: 'password' })
  ;(await t.post('/two-factor-challenge', { code: totpCode(secret, Date.now()) })).assertRedirect('/settings/password')
  await t.assertAuthenticated()
})

test("a blank recovery code is refused on its own field, and doesn't count toward the five", async () => {
  const user = await User.factory().create()
  const { secret } = await withAuthenticatorApp(user)

  await t.post('/login', { email: user.email, password: 'password' })
  for (let attempt = 0; attempt < 5; attempt++) {
    ;(await t.post('/two-factor-challenge', { code: '', recovery_code: '   ' })).assertSessionHasErrors({ recovery_code: INVALID_RECOVERY_CODE })
  }
  // Past the two-factor limiter's minute, the same login still takes a code: none of the five counted.
  t.travel(2).minutes()
  ;(await t.post('/two-factor-challenge', { code: totpCode(secret, Date.now()), recovery_code: '' })).assertRedirect('/dashboard')
  await t.assertAuthenticated()
})
