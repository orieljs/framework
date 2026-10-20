import { ConfigRepository } from '@orieljs/framework/contracts'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { test } from 'vitest'
import { IntegrationTest } from './support/IntegrationTest'

const t = IntegrationTest.boot({ uses: [RefreshDatabase] })

test('login through the web group sets a session cookie that carries to the next request', async () => {
  await t.user({ email: 'ann@example.com' })
  const login = await t.post('/login', { email: 'ann@example.com', password: 'secret' }) // CSRF skipped in unit tests
  login.assertRedirect('/dashboard').assertCookie(String(t.app.make(ConfigRepository).get('session.cookie')))
  ;(await t.get('/dashboard')).assertOk().assertSee('Ann')
  // As in Laravel, flushSession() empties the stored session: the next request is a guest's.
  t.flushSession()
  ;(await t.get('/dashboard')).assertRedirect('/login')
})

test('withSession() after a request sets keys on the stored session, as in Laravel', async () => {
  ;(await t.withSession({ cart: [1] }).get('/session-cart')).assertJson({ cart: [1] })
  ;(await t.withSession({ cart: [2] }).get('/session-cart')).assertJson({ cart: [2] })
  ;(await t.get('/session-cart')).assertJson({ cart: [2] })
  t.flushSession()
  ;(await t.get('/session-cart')).assertJson({ cart: null })
})

test('actingAs works with the auth middleware, request.user() and inject(AuthManager)', async () => {
  const user = await t.user()
  ;(await t.actingAs(user).get('/dashboard')).assertOk().assertSee('Ann')
  ;(await t.get('/whoami')).assertOk().assertSee('Ann')
})

test('a guest on a bound route behind auth is redirected to login, not 404 (binding after auth)', async () => {
  ;(await t.get('/posts/999')).assertRedirect('/login')
})

test('actingAs, then POST /logout through the web group, leaves a guest', async () => {
  ;(await t.actingAs(await t.user()).post('/logout')).assertRedirect('/')
  await t.assertGuest()
  ;(await t.get('/dashboard')).assertRedirect('/login')
})

test('a queued cookie and redirect().withCookie are encrypted by EncryptCookies and readable by assertCookie', async () => {
  ;(await t.get('/cookie')).assertCookie('flavour', 'mint')
  ;(await t.get('/cookie-redirect')).assertCookie('flavour', 'mint')
})

test('after a full logout, the actingAs guard stays the default guard without another actingAs call', async () => {
  t.app.make(ConfigRepository).set('auth.guards.admin', { driver: 'session', provider: 'users' })
  await t.actingAs(await t.user(), 'admin').post('/logout') // logs out the default guard, leaving no actingAs user
  ;(await t.get('/guard')).assertSee('admin')
})
