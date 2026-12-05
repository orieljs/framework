import { Crypt, totpCode, TwoFactor } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import { User } from '../../../app/Models/User'
import { TestCase } from '../../TestCase'
import { withAuthenticatorApp } from '../../TwoFactor'

const t = TestCase.boot({ uses: [RefreshDatabase] })

const INVALID_CODE = 'The provided two-factor authentication code was invalid.'
const JSON_ROUTES = ['/settings/two-factor/qr-code', '/settings/two-factor/secret-key', '/settings/two-factor/recovery-codes']

interface TwoFactorProps {
  enabled: boolean
  settingUp: boolean
  showRecoveryCodes: boolean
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
  const { enabled, settingUp, showRecoveryCodes } = response.inertiaPage().props as unknown as TwoFactorProps
  return { enabled, settingUp, showRecoveryCodes }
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

test('the setup key, the QR code and the recovery codes come as JSON behind auth and password.confirm', async () => {
  for (const uri of JSON_ROUTES) {
    ;(await t.getJson(uri)).assertUnauthorized().assertJson({ message: 'Unauthenticated.' })
  }
  const user = await User.factory().create()
  t.actingAs(user)
  for (const uri of JSON_ROUTES) {
    ;(await t.getJson(uri)).assertStatus(423).assertJson({ message: 'Password confirmation required.' })
  }

  t.withSession({ 'auth.password_confirmed_at': Math.floor(Date.now() / 1000) })
  await t.post('/settings/two-factor')
  ;(await t.getJson('/settings/two-factor/secret-key')).assertOk()
  t.travel(3).hours()
  t.travel(1).minutes()
  ;(await t.getJson('/settings/two-factor/secret-key')).assertStatus(423)
})

test('enabling starts a setup whose QR code and setup key come as no-store JSON, never in the page', async () => {
  await confirmed()
  expect(await page()).toEqual({ enabled: false, settingUp: false, showRecoveryCodes: false })
  ;(await t.getJson('/settings/two-factor/secret-key')).assertNotFound()

  ;(await t.post('/settings/two-factor')).assertRedirect('/settings/two-factor')
  expect(await page()).toEqual({ enabled: false, settingUp: true, showRecoveryCodes: false })

  const { secretKey } = (await t.getJson('/settings/two-factor/secret-key')).assertOk().assertHeader('Cache-Control', 'no-store').json<{ secretKey: string }>()
  expect(secretKey).toMatch(/^[A-Z2-7]{32}$/)
  const qr = (await t.getJson('/settings/two-factor/qr-code')).assertOk().assertHeader('Cache-Control', 'no-store').json<{ svg: string; url: string }>()
  expect(qr.svg).toMatch(/^<svg[\s>]/)
  expect(qr.url.startsWith('otpauth://totp/')).toBe(true)
  expect(qr.url).toContain(`?secret=${secretKey}&`)

  // A full load: neither the props in data-page nor anything else in the HTML holds the key (U1).
  ;(await t.get('/settings/two-factor')).assertOk().assertDontSee(secretKey)
  // The same setup until it is confirmed.
  expect((await t.getJson('/settings/two-factor/secret-key')).json<{ secretKey: string }>().secretKey).toBe(secretKey)
})

test("a wrong code doesn't turn it on; the right one does, and the page asks for the 8 codes once, with none in the session", async () => {
  await confirmed()
  await t.post('/settings/two-factor')
  const { secretKey } = (await t.getJson('/settings/two-factor/secret-key')).json<{ secretKey: string }>()
  const right = totpCode(secretKey, Date.now())

  ;(await t.post('/settings/two-factor/confirm', { code: right === '000000' ? '111111' : '000000' })).assertSessionHasErrors({ code: INVALID_CODE })
  expect(await page()).toEqual({ enabled: false, settingUp: true, showRecoveryCodes: false })
  ;(await t.getJson('/settings/two-factor/recovery-codes')).assertNotFound()

  const confirming = (await t.post('/settings/two-factor/confirm', { code: right })).assertRedirect('/settings/two-factor').assertSessionHasNoErrors()
  const session = JSON.stringify(confirming.session().all())
  expect(await page()).toEqual({ enabled: true, settingUp: false, showRecoveryCodes: true })
  const codes = (await t.getJson('/settings/two-factor/recovery-codes')).assertOk().assertHeader('Cache-Control', 'no-store').json<string[]>()
  expect(codes).toHaveLength(8)
  for (const code of codes) {
    expect(code).toMatch(/^[a-z0-9]{5}-[a-z0-9]{5}$/)
    expect(session, 'the session after confirming (F3)').not.toContain(code)
  }
  expect((await page()).showRecoveryCodes).toBe(false)
  ;(await t.getJson('/settings/two-factor/secret-key')).assertNotFound()
})

test('regenerating makes new codes, and the page asks for them', async () => {
  const user = await confirmed()
  const { recoveryCodes: old } = await withAuthenticatorApp(user)

  ;(await t.post('/settings/two-factor/recovery-codes')).assertRedirect('/settings/two-factor').assertSessionMissing('recoveryCodes')
  expect(await page()).toEqual({ enabled: true, settingUp: false, showRecoveryCodes: true })
  const fresh = (await t.getJson('/settings/two-factor/recovery-codes')).json<string[]>()
  expect(fresh).toHaveLength(8)
  expect(fresh.filter((code) => old.includes(code))).toEqual([])
  expect(await TwoFactor.recoveryCodes((await user.fresh())!)).toEqual(fresh)
})

test('showing the codes never makes new ones: with every code spent it answers [] and stores none', async () => {
  const user = await confirmed()
  await withAuthenticatorApp(user)
  user.forceFill({ two_factor_recovery_codes: Crypt.encryptString('[]') })
  await user.save()

  expect((await t.getJson('/settings/two-factor/recovery-codes')).assertOk().json<string[]>()).toEqual([])
  expect(await TwoFactor.storedRecoveryCodes((await user.fresh())!)).toEqual([])
})

test('disabling turns it off: the next login asks for the password only', async () => {
  const user = await confirmed()
  await withAuthenticatorApp(user)

  ;(await t.delete('/settings/two-factor')).assertRedirect('/settings/two-factor')
  expect(await page()).toEqual({ enabled: false, settingUp: false, showRecoveryCodes: false })
  ;(await t.getJson('/settings/two-factor/recovery-codes')).assertNotFound()
  await t.post('/logout')

  ;(await t.post('/login', { email: user.email, password: 'password' })).assertRedirect('/dashboard')
  await t.assertAuthenticated()
})

test("the page's history isn't encrypted: it holds nothing secret", async () => {
  await confirmed()
  await t.post('/settings/two-factor')
  expect((await t.get('/settings/two-factor')).assertOk().inertiaPage()).not.toHaveProperty('encryptHistory', true)
})
