import { totpCode, TwoFactor } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'
import { withAuthenticatorApp } from '../../TwoFactor'

const t = TestCase.boot({ uses: [RefreshDatabase] })

interface TwoFactorProps {
  enabled: boolean
  setup: { qrCode: string; secret: string } | null
  recoveryCodes: string[] | null
}

/** A signed-in user who confirmed their password just now. */
async function confirmed() {
  const user = await User.factory().create()
  t.actingAs(user).withSession({ 'auth.password_confirmed_at': Math.floor(Date.now() / 1000) })
  return user
}

async function page(): Promise<TwoFactorProps> {
  const response = await t.get('/settings/two-factor')
  response.assertOk().assertInertia((page) => page.component('Settings/TwoFactor'))
  const { enabled, setup, recoveryCodes } = response.inertiaPage().props as unknown as TwoFactorProps
  return { enabled, setup, recoveryCodes }
}

test('the page asks for the password first, and the confirmation lasts auth.password_timeout', async () => {
  const user = await User.factory().create()

  ;(await t.actingAs(user).get('/settings/two-factor')).assertRedirect('/confirm-password')
  await t.actingAs(user).post('/confirm-password', { password: 'password' })
  ;(await t.actingAs(user).get('/settings/two-factor')).assertOk()

  t.travel(3).hours()
  t.travel(1).minutes()
  ;(await t.actingAs(user).get('/settings/two-factor')).assertRedirect('/confirm-password')
})

test('every two-factor form needs the password confirmed', async () => {
  const user = await User.factory().create()

  for (const [method, uri] of [
    ['post', '/settings/two-factor'],
    ['delete', '/settings/two-factor'],
    ['post', '/settings/two-factor/confirm'],
    ['post', '/settings/two-factor/recovery-codes'],
  ] as const) {
    ;(await t.actingAs(user)[method](uri)).assertRedirect('/confirm-password')
  }
  expect(TwoFactor.hasApp((await user.fresh())!)).toBe(false)
})

test('enabling shows the QR code and setup key until confirmed', async () => {
  await confirmed()
  expect(await page()).toEqual({ enabled: false, setup: null, recoveryCodes: null })

  ;(await t.post('/settings/two-factor')).assertRedirect('/settings/two-factor')
  const { enabled, setup } = await page()
  expect(enabled).toBe(false)
  expect(setup!.qrCode.startsWith('data:image/svg+xml;base64,')).toBe(true)
  expect(setup!.secret).toMatch(/^[A-Z2-7]{32}$/)

  expect((await page()).setup!.secret).toBe(setup!.secret)
})

test("a wrong code doesn't turn it on; the right one does and shows 8 recovery codes once", async () => {
  await confirmed()
  await t.post('/settings/two-factor')
  const { secret } = (await page()).setup!
  const right = totpCode(secret, Date.now())

  ;(await t.post('/settings/two-factor/confirm', { code: right === '000000' ? '111111' : '000000' })).assertSessionHasErrors({
    code: 'The provided two-factor authentication code was invalid.',
  })
  expect((await page()).enabled).toBe(false)

  ;(await t.post('/settings/two-factor/confirm', { code: right })).assertRedirect('/settings/two-factor').assertSessionHasNoErrors()
  const confirmedPage = await page()
  expect(confirmedPage.enabled).toBe(true)
  expect(confirmedPage.setup).toBeNull()
  expect(confirmedPage.recoveryCodes).toHaveLength(8)

  expect((await page()).recoveryCodes).toBeNull()
})

test('regenerating replaces the codes', async () => {
  const user = await confirmed()
  const { recoveryCodes: old } = await withAuthenticatorApp(user)

  ;(await t.post('/settings/two-factor/recovery-codes')).assertRedirect('/settings/two-factor')
  const fresh = (await page()).recoveryCodes!

  expect(fresh).toHaveLength(8)
  expect(fresh.filter((code) => old.includes(code))).toEqual([])
  expect(await TwoFactor.recoveryCodes((await user.fresh())!)).toEqual(fresh)
})

test('disabling turns it off: the next login asks for the password only', async () => {
  const user = await confirmed()
  await withAuthenticatorApp(user)

  ;(await t.delete('/settings/two-factor')).assertRedirect('/settings/two-factor')
  expect((await page()).enabled).toBe(false)
  await t.post('/logout')

  ;(await t.post('/login', { email: user.email, password: 'password' })).assertRedirect('/dashboard')
  await t.assertAuthenticated()
})
