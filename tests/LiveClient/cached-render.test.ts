import { afterAll, beforeAll, expect, test } from 'vitest'
import { startLiveServer, type LiveServer } from './server'

let server: LiveServer
beforeAll(async () => void (server = await startLiveServer()))
afterAll(async () => await server?.close())

test('a Live component renders on a route without a session and sets no cookie', async () => {
  const response = await fetch(`${server.url}/browser/cached`)
  expect(response.status).toBe(200)
  expect(response.headers.get('set-cookie')).toBeNull()
  expect(response.headers.get('cache-control')).toContain('s-maxage=60')
  expect(await response.text()).toContain('id="count"')
})
