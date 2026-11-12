import { StartSession, VerifyCsrfToken } from '@orieljs/framework'
import { ConfigRepository, Router } from '@orieljs/framework/contracts'
import { beforeEach, test } from 'vitest'
import { IntegrationTest } from './support/IntegrationTest'

const t = IntegrationTest.boot()

beforeEach(() => {
  t.app.make(ConfigRepository).set('app.key', '')
  t.app
    .make(Router)
    .get('/no-cookies', () => new Response('a page for everyone'))
    .middleware('web')
    .withoutMiddleware(StartSession, VerifyCsrfToken)
})

test('a page that uses no cookies works without APP_KEY, through the real stack', async () => {
  ;(await t.get('/no-cookies')).assertOk().assertSee('a page for everyone')
})

test('so does one a browser sends analytics cookies to', async () => {
  ;(await t.withUnencryptedCookie('_ga', 'GA1.2.3').get('/no-cookies')).assertOk()
})
