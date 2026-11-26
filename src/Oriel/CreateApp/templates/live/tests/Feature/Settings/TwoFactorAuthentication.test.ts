import { Live, totpCode, TwoFactor } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import Login from '../../../app/Live/Auth/Login'
import TwoFactorSettings from '../../../app/Live/Settings/TwoFactor'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'
import { withAuthenticatorApp } from '../../TwoFactor'

const t = TestCase.boot({ uses: [RefreshDatabase] })

/** A signed-in user who confirmed their password just now. */
async function confirmed() {
  const user = await User.factory().create()
  t.actingAs(user).withSession({ 'auth.password_confirmed_at': Math.floor(Date.now() / 1000) })
  return user
}

test('the page asks for the password first, and the confirmation lasts auth.password_timeout', async () => {
  const user = await User.factory().create()

  ;(await t.actingAs(user).get('/settings/two-factor')).assertRedirect('/confirm-password')
  t.withSession({ 'auth.password_confirmed_at': Math.floor(Date.now() / 1000) })
  ;(await t.get('/settings/two-factor')).assertOk().assertSee('Two-factor authentication')

  t.travel(3).hours()
  t.travel(1).minutes()
  ;(await t.get('/settings/two-factor')).assertRedirect('/confirm-password')
})

test('enabling shows the QR code and setup key until confirmed', async () => {
  const user = await confirmed()
  const component = await Live.test(TwoFactorSettings)
  component.assertSee('Enable two-factor').assertDontSee('QR code')

  await component.call('enable')
  const { secret } = (await TwoFactor.appSetup((await user.fresh())!))!
  component.assertSeeHtml('<img class="qr-code" src="data:image/svg+xml;base64,').assertSee(secret).assertSee('Setup key')

  ;(await Live.test(TwoFactorSettings)).assertSee(secret)
})

test("a wrong code doesn't turn it on; the right one does and shows 8 recovery codes once", async () => {
  const user = await confirmed()
  const component = await Live.test(TwoFactorSettings)
  await component.call('enable')
  const { secret } = (await TwoFactor.appSetup((await user.fresh())!))!
  const right = totpCode(secret, Date.now())

  await component.set('code', right === '000000' ? '111111' : '000000')
  await component.call('confirm')
  component.assertHasErrors('code').assertSee('The provided two-factor authentication code was invalid.')
  expect(TwoFactor.hasApp((await user.fresh())!)).toBe(false)

  await component.set('code', right)
  await component.call('confirm')
  const codes = await TwoFactor.recoveryCodes((await user.fresh())!)
  expect(codes).toHaveLength(8)
  component.assertHasNoErrors().assertSee('Disable two-factor').assertSee(codes[0]!).assertSee('Download codes')

  await component.refresh()
  component.assertDontSee(codes[0]!).assertDontSee('Download codes')
})

test('regenerating replaces the codes', async () => {
  const user = await confirmed()
  const { recoveryCodes: old } = await withAuthenticatorApp(user)

  const component = await Live.test(TwoFactorSettings)
  await component.call('regenerate')
  const fresh = await TwoFactor.recoveryCodes((await user.fresh())!)

  expect(fresh.filter((code) => old.includes(code))).toEqual([])
  component.assertSee(fresh[0]!).assertDontSee(old[0]!)
})

test('disabling turns it off: the next login asks for the password only', async () => {
  const user = await confirmed()
  await withAuthenticatorApp(user)

  const component = await Live.test(TwoFactorSettings)
  await component.call('disable')
  component.assertSee('Enable two-factor')
  await t.flushSession()

  const login = await Live.test(Login)
  await login.set({ email: user.email, password: 'password' })
  await login.call('login')
  login.assertRedirect('/dashboard')
  await t.assertAuthenticated()
})
