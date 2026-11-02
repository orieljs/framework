import { Encrypter, generateAppKey, parseKey } from '@orieljs/encryption'
import { beforeEach, expect, test } from 'vitest'
import { TWO_FACTOR_DEFAULTS, type TwoFactorConfig } from '../../../src/Oriel/Auth/TwoFactor/config'
import { TwoFactorStore } from '../../../src/Oriel/Auth/TwoFactor/store'
import { createUser, db, resetDatabase } from '../support'

const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'
const encrypter = new Encrypter(parseKey(generateAppKey()))
let config: TwoFactorConfig
const store = new TwoFactorStore(encrypter, () => config)

beforeEach(() => {
  resetDatabase()
  config = { ...TWO_FACTOR_DEFAULTS, enabled: true }
})

test('the secret and recovery codes are encrypted at rest', async () => {
  const user = await createUser()
  await store.setSecret(user, SECRET)
  await store.setRecoveryCodes(user, ['aaaaa-bbbbb', 'ccccc-ddddd'])
  const row = db.rows('users')[0]!
  expect(String(row.two_factor_secret)).not.toContain('GEZDGNBV')
  expect(String(row.two_factor_recovery_codes)).not.toContain('aaaaa')
  expect(store.secret(user)).toBe(SECRET)
  expect(store.recoveryCodes(user)).toEqual(['aaaaa-bbbbb', 'ccccc-ddddd'])
})

test('an unconfirmed app falls back to email; confirmed, it is the method', async () => {
  const user = await createUser()
  await store.setSecret(user, SECRET)
  await store.setMethod(user, 'app')
  expect(store.method(user)).toBe('email')
  await store.confirm(user)
  expect(store.confirmedAt(user)).toBeInstanceOf(Date)
  expect(store.method(user)).toBe('app')
})

test('a new secret needs confirming again', async () => {
  const user = await createUser()
  await store.setSecret(user, SECRET)
  await store.confirm(user)
  await store.setMethod(user, 'app')
  await store.setSecret(user, 'MFRGGZDFMZTWQ2LK')
  expect(store.confirmedAt(user)).toBeUndefined()
  expect(store.method(user)).toBe('email')
})

test('a method the app turned off is never chosen', async () => {
  const user = await createUser()
  await store.setSecret(user, SECRET)
  await store.confirm(user)
  await store.setMethod(user, 'app')
  config = { ...config, methods: ['email'] }
  expect(store.method(user)).toBe('email')
  config = { ...config, methods: ['app'] }
  await store.setSecret(user, null)
  expect(store.method(user)).toBeUndefined()
})
