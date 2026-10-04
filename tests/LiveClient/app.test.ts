import { afterAll, beforeAll, expect, test } from 'vitest'
import { startLiveServer, type LiveServer } from './server'

let server: LiveServer
beforeAll(async () => void (server = await startLiveServer()))
afterAll(() => server.close())

test('the test app serves full-page components with their snapshot and the XSRF cookie', async () => {
  const response = await fetch(`${server.url}/counter`)
  expect(response.status).toBe(200)
  expect(await response.text()).toMatch(/<div o:snapshot="[^"]+" o:effects="\{\}" o:id="[\w-]{20}">/)
  expect(response.headers.getSetCookie().some((cookie) => cookie.startsWith('XSRF-TOKEN='))).toBe(true)
})

test('the update endpoint answers', async () => {
  const response = await fetch(`${server.url}/oriel/live/update`, { method: 'POST' })
  expect(response.status).toBe(419)
})
