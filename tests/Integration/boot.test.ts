import { defaultProviders, NotFoundHttpError, RouteModelNotFoundError } from '@orieljs/framework'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import { IntegrationTest } from './support/IntegrationTest'

const t = IntegrationTest.boot({ uses: [RefreshDatabase] })

test('the app boots every default provider, in order, before the app provider', () => {
  const names = t.app.getProviders().map((p) => p.constructor.name)
  expect(names).toEqual([...defaultProviders().map((p) => p.name), 'AppServiceProvider'])
})

test('Route.pattern from AppServiceProvider keeps a non-numeric id from matching any route', async () => {
  // With the pattern the route never matches (NotFoundHttpError); without it 'abc' would reach model binding and
  // fail there (RouteModelNotFoundError), which is also a 404 status.
  const request = t
    .withoutExceptionHandling()
    .actingAs(await t.user())
    .get('/posts/abc')
  await expect(request).rejects.toBeInstanceOf(NotFoundHttpError)
  await expect(request).rejects.not.toBeInstanceOf(RouteModelNotFoundError)
})

test('route files load after every provider booted', async () => {
  ;(await t.get('/booted-before-routes')).assertOk().assertExactJson({ providersBooted: true })
})

test('the home page renders a TSX view through the real stack', async () => {
  ;(await t.get('/')).assertOk().assertViewIs('home').assertSee('Oriel')
})
