import { expect, test } from 'vitest'
import providers from '../../bootstrap/providers'
import { TestCase } from '../TestCase'

const t = TestCase.boot()

test('the application boots in the testing environment with its providers', () => {
  expect(t.app.environment()).toBe('testing')
  const registered = t.app.getProviders()
  for (const provider of providers) expect(registered.some((instance) => instance instanceof provider)).toBe(true)
})

test('the health route answers', async () => {
  ;(await t.get('/up')).assertOk().assertSee('Application up')
})

test('unknown pages are 404', async () => {
  ;(await t.get('/missing')).assertNotFound()
})
