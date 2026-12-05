import type { Application } from '@orieljs/foundation'
import { totpCode, TwoFactor, TwoFactorAppAlreadyEnabledError, TwoFactorAppDisabled, TwoFactorAppEnabled, TwoFactorManager, verifyTotp } from '@orieljs/auth'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createUser, User } from '../support'
import { bootTwoFactor, credentials, storeOf, visit } from './support'

let app: Application
let events: object[]
const manager = () => app.make(TwoFactorManager)
const named = (cls: abstract new (...args: never[]) => object) => events.filter((event) => event instanceof cls)
const fresh = async (user: User) => (await User.find(user.getKey()))!

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  ;({ app, events } = await bootTwoFactor())
})
afterEach(() => vi.useRealTimers())

test('enableApp gives the secret, its otpauth URL and a QR code; nothing counts until confirmed', async () => {
  const user = await createUser()
  const setup = await app.run(() => manager().enableApp(user))
  expect(setup.secret).toMatch(/^[A-Z2-7]{32}$/)
  expect(setup.url).toBe(`otpauth://totp/Oriel:ann%40example.com?secret=${setup.secret}&issuer=Oriel&algorithm=SHA1&digits=6&period=30`)
  expect(setup.svg.startsWith('<svg')).toBe(true)
  expect(app.run(() => storeOf(app).method(user))).toBe('email')
})

test('a wrong confirm code leaves email; the right one makes the app the method and gives 8 recovery codes', async () => {
  const user = await createUser()
  const { secret } = await app.run(() => manager().enableApp(user))
  const right = totpCode(secret, Date.now())
  expect(await app.run(() => manager().confirmApp(user, right === '000000' ? '111111' : '000000'))).toBe(false)
  expect(app.run(() => storeOf(app).method(user))).toBe('email')
  expect(await app.run(() => manager().confirmApp(user, right))).toBe(true)
  expect(app.run(() => storeOf(app).method(user))).toBe('app')
  expect(await app.run(() => manager().recoveryCodes(user))).toHaveLength(8)
  expect(named(TwoFactorAppEnabled)).toHaveLength(1)
})

test('hasApp is true only once the app is confirmed', async () => {
  const user = await createUser()
  expect(app.run(() => manager().hasApp(user))).toBe(false)

  const { secret } = await app.run(() => manager().enableApp(user))
  expect(app.run(() => manager().hasApp(user))).toBe(false)

  await app.run(() => manager().confirmApp(user, totpCode(secret, Date.now())))
  expect(app.run(() => manager().hasApp(user))).toBe(true)

  await app.run(() => manager().disableApp(user))
  expect(app.run(() => manager().hasApp(user))).toBe(false)
})

test("appSetup gives an unconfirmed app's secret, URL and QR code; nothing before enableApp() or once confirmed", async () => {
  const user = await createUser()
  expect(await app.run(() => manager().appSetup(user))).toBeUndefined()

  const setup = await app.run(() => manager().enableApp(user))
  expect(await app.run(() => manager().appSetup(user))).toEqual(setup)
  expect(await app.run(async () => manager().appSetup(await fresh(user)))).toEqual(setup)

  await app.run(() => manager().confirmApp(user, totpCode(setup.secret, Date.now())))
  expect(await app.run(() => manager().appSetup(user))).toBeUndefined()

  await app.run(() => manager().disableApp(user))
  expect(await app.run(() => manager().appSetup(user))).toBeUndefined()
})

test('enableApp on a confirmed app throws, names disableApp, and keeps the app working', async () => {
  const user = await createUser()
  const { secret } = await app.run(() => manager().enableApp(user))
  await app.run(() => manager().confirmApp(user, totpCode(secret, Date.now())))
  const confirmedAt = app.run(() => storeOf(app).confirmedAt(user))

  const again = app.run(() => manager().enableApp(user))

  await expect(again).rejects.toBeInstanceOf(TwoFactorAppAlreadyEnabledError)
  await expect(again).rejects.toThrow("This user's authenticator app is set up already. Call TwoFactor.disableApp(user) first to set up another.")
  expect(app.run(() => storeOf(app).confirmedAt(user))).toEqual(confirmedAt)
  expect(app.run(() => manager().hasApp(user))).toBe(true)
  const kept = app.run(() => storeOf(app).secret(user))!
  expect(kept).toBe(secret)
  expect(verifyTotp(kept, totpCode(secret, Date.now()), Date.now())).toBeDefined()
})

test('enableApp again before confirming replaces the unconfirmed secret', async () => {
  const user = await createUser()
  const first = await app.run(() => manager().enableApp(user))

  const second = await app.run(() => manager().enableApp(user))

  expect(second.secret).not.toBe(first.secret)
  expect(app.run(() => storeOf(app).secret(user))).toBe(second.secret)
})

test('disableApp goes back to email and forgets the secret', async () => {
  const user = await createUser()
  const { secret } = await app.run(() => manager().enableApp(user))
  await app.run(() => manager().confirmApp(user, totpCode(secret, Date.now())))
  await app.run(() => manager().disableApp(user))
  const reloaded = await fresh(user)
  expect(app.run(() => storeOf(app).secret(reloaded))).toBeUndefined()
  expect(app.run(() => storeOf(app).method(reloaded))).toBe('email')
  expect(named(TwoFactorAppDisabled)).toHaveLength(1)
})

test('recoveryCodes creates them on first ask and keeps them; regenerating replaces them all', async () => {
  const user = await createUser()
  const first = await app.run(() => TwoFactor.recoveryCodes(user))
  expect(first).toHaveLength(8)
  expect(await app.run(() => manager().recoveryCodes(user))).toEqual(first)
  const again = await app.run(() => manager().regenerateRecoveryCodes(user))
  expect(again).toHaveLength(8)
  expect(again.filter((code) => first.includes(code))).toEqual([])
  await visit(app, async (twoFactor) => {
    await twoFactor.attempt(credentials)
    expect(await twoFactor.verify(first[0]!)).toBe(false)
    expect(await twoFactor.verify(again[0]!)).toBe(true)
  })
})

test('storedRecoveryCodes reads the codes and never makes them: none before, the same after', async () => {
  const user = await createUser()
  expect(await app.run(() => TwoFactor.storedRecoveryCodes(user))).toEqual([])
  expect(await app.run(() => storeOf(app).recoveryCodes(user))).toEqual([])
  const made = await app.run(() => manager().regenerateRecoveryCodes(user))
  expect(await app.run(() => TwoFactor.storedRecoveryCodes(user))).toEqual(made)
})

test('setMethod chooses among the open methods', async () => {
  const user = await createUser()
  await app.run(() => manager().setMethod(user, 'app'))
  expect(app.run(() => storeOf(app).method(user))).toBe('email')
})

test('disableApp forgets the recovery codes: an old one no longer signs in', async () => {
  const user = await createUser()
  const { secret } = await app.run(() => manager().enableApp(user))
  await app.run(() => manager().confirmApp(user, totpCode(secret, Date.now())))
  const codes = await app.run(() => manager().recoveryCodes(user))
  await app.run(() => manager().disableApp(user))
  expect((await fresh(user)).getAttribute('two_factor_recovery_codes')).toBeNull()
  await visit(app, async (twoFactor) => {
    expect(await twoFactor.attempt(credentials)).toBe('challenge')
    expect(await twoFactor.verify(codes[0]!)).toBe(false)
  })
})

test('confirmApp makes new recovery codes, even for a user who had some', async () => {
  const user = await createUser()
  const old = await app.run(() => manager().recoveryCodes(user))
  const { secret } = await app.run(() => manager().enableApp(user))
  await app.run(() => manager().confirmApp(user, totpCode(secret, Date.now())))
  const now = app.run(() => storeOf(app).recoveryCodes(user))
  expect(now).toHaveLength(8)
  expect(now.filter((code) => old.includes(code))).toEqual([])
})

test("a login pending while the app is disabled can't finish with an old recovery code", async () => {
  const user = await createUser()
  const { secret } = await app.run(() => manager().enableApp(user))
  await app.run(() => manager().confirmApp(user, totpCode(secret, Date.now())))
  const codes = await app.run(() => manager().recoveryCodes(user))
  await visit(app, async (twoFactor) => {
    expect(await twoFactor.attempt(credentials)).toBe('challenge')
    await twoFactor.disableApp(await fresh(user))
    expect(await twoFactor.verify(codes[0]!)).toBe(false)
  })
})
