import { expect, test } from 'vitest'
import { TestCase } from '../TestCase'

const t = TestCase.boot()

test('the application boots in the testing environment with every framework provider', () => {
  expect(t.app.environment()).toBe('testing')
  expect(t.app.getProviders()).toHaveLength(24) // 23 framework providers + AppServiceProvider
})

test('the health route answers', async () => {
  ;(await t.get('/up')).assertOk().assertSee('Application up')
})

test('unknown pages are 404', async () => {
  ;(await t.get('/missing')).assertNotFound()
})
