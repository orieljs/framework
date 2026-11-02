import { AuthFactory } from '@orieljs/contracts'
import { expect, test } from 'vitest'
import { createUser } from '../support'
import { bootTwoFactor, credentials, visit } from './support'

test('with methods: [app] only, a user without an app signs in with the password alone (two-factor is their choice)', async () => {
  const { app, sent } = await bootTwoFactor({ enabled: true, methods: ['app'], default: 'app' })
  await createUser()
  await visit(app, async (twoFactor) => {
    expect(await twoFactor.attempt(credentials)).toBe('authenticated')
    expect(await app.make(AuthFactory).guard().check()).toBe(true)
  })
  expect(sent).toEqual([])
})
