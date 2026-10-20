import { ConfigRepository } from '@orieljs/framework/contracts'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { test } from 'vitest'
import { IntegrationTest } from './support/IntegrationTest'

const t = IntegrationTest.boot({ uses: [RefreshDatabase] })

async function logIn(): Promise<void> {
  await t.user({ email: 'ann@example.com' })
  ;(await t.post('/login', { email: 'ann@example.com', password: 'secret' })).assertRedirect('/dashboard') // CSRF skipped in unit tests
}

async function token(): Promise<string> {
  const ann = await t.user()
  return (await ann.createToken('cli')).plainTextToken
}

test('a route without the auth middleware gets the signed-in user from await request().user()', async () => {
  await logIn()
  ;(await t.get('/me')).assertOk().assertSee('Ann')
})

test('actingAs reaches await request().user() on a route without the auth middleware', async () => {
  ;(await t.actingAs(await t.user({ name: 'Bea' })).get('/me')).assertOk().assertSee('Bea')
})

test('with nobody signed in, await request().user() is undefined', async () => {
  ;(await t.get('/me')).assertOk().assertSee('guest')
})

test('await request().user("token") resolves through the named guard', async () => {
  const plainTextToken = await token()
  ;(await t.withToken(plainTextToken).get('/me/token')).assertOk().assertSee('Ann')
  ;(await t.withoutToken().get('/me/token')).assertOk().assertSee('guest')
})

test('the user is resolved once per request: the same instance, one lookup', async () => {
  await logIn()
  ;(await t.get('/me/twice')).assertOk().assertJson({ same: true, lookups: 1 })
})

test('on an API route the token guard gives the user, and auth:token makes it the default guard', async () => {
  const plainTextToken = await token()
  ;(await t.withToken(plainTextToken).getJson('/api/me')).assertOk().assertJson({ user: null, token: 'Ann', started: false })
  ;(await t.withToken(plainTextToken).getJson('/api/user')).assertOk().assertJson({ name: 'Ann' })
})

test('a route with no session never starts one: the default (session) guard finds nobody', async () => {
  const response = await t.getJson('/api/me')
  response.assertOk().assertJson({ user: null, token: null, started: false })
  response.assertCookieMissing(String(t.app.make(ConfigRepository).get('session.cookie')))
})
