import { makeRedisClient } from '@orieljs/session'
import { expect, test } from 'vitest'

test('makeRedisClient keeps db and password when a url is given', async () => {
  const client = await makeRedisClient({ url: 'redis://127.0.0.1:6379', db: 5, password: 'secret', lazyConnect: true } as never)
  expect(client.options.db).toBe(5)
  expect(client.options.password).toBe('secret')
  client.disconnect()
})
