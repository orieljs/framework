import { afterAll, beforeAll, expect, test } from 'vitest'
import { startLiveServer, type LiveServer } from './server'

let server: LiveServer
beforeAll(async () => void (server = await startLiveServer()))
afterAll(async () => await server?.close())

test('GET /oriel/live/session answers 204, starts a session and sets XSRF-TOKEN', async () => {
  const response = await fetch(`${server.url}/oriel/live/session`)
  expect(response.status).toBe(204)
  expect(await response.text()).toBe('')
  const cookies = response.headers.getSetCookie().map((cookie) => cookie.split('=')[0])
  expect(cookies).toContain('XSRF-TOKEN')
  expect(cookies.some((name) => name !== 'XSRF-TOKEN')).toBe(true)
  expect(response.headers.get('cache-control')).toContain('no-store')
})
