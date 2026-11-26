import { config, TwoFactor } from '@orieljs/framework'
import { Session } from '@orieljs/framework/contracts'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import { User } from '../../app/Models/User'
import { TestCase } from '../TestCase'
import { withAuthenticatorApp } from '../TwoFactor'

const t = TestCase.boot({ uses: [RefreshDatabase] })

/** Runs `callback` as a request would, with a started session (logging in writes to it). */
async function inRequest<T>(callback: () => Promise<T>): Promise<T> {
  const scope = t.app.createScope()
  return scope.run(async () => {
    await scope.make(Session).start()
    return callback()
  })
}

test('two-factor is on, for the authenticator app only', () => {
  expect(config('auth.two_factor')).toEqual({ enabled: true, methods: ['app'] })
})

test('a user without an app has no second factor', async () => {
  const user = await User.factory().create()

  expect(await inRequest(() => TwoFactor.attempt({ email: user.email, password: 'password' }))).toBe('authenticated')
})

test('a user with an app is asked for a code', async () => {
  const user = await User.factory().create()
  const { recoveryCodes } = await withAuthenticatorApp(user)

  expect(recoveryCodes).toHaveLength(8)
  expect(await inRequest(() => TwoFactor.attempt({ email: user.email, password: 'password' }))).toBe('challenge')
})

test('the User hides the two-factor secret and recovery codes', async () => {
  const user = await User.factory().create()
  await withAuthenticatorApp(user)

  const json = (await user.fresh())!.toJSON() as Record<string, unknown>
  expect(Object.keys(json)).not.toContain('two_factor_secret')
  expect(Object.keys(json)).not.toContain('two_factor_recovery_codes')
  expect(json.two_factor_confirmed_at).toBeDefined()
})
