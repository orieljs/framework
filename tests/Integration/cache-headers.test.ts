import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import { IntegrationTest } from './support/IntegrationTest'

const t = IntegrationTest.boot({ uses: [RefreshDatabase] })

test("the real web group's cookies keep cache.headers off the page", async () => {
  const response = await t.get('/cache-headers')
  response.assertOk().assertHeaderMissing('etag')
  expect(response.headers.get('cache-control') ?? '').not.toContain('public')
  expect(response.headers.get('set-cookie')).not.toBeNull()
})
