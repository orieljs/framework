import { browserWindow, visit } from '../InertiaClient/conformance/browser'
import { Live } from '@orieljs/live-client'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { startLiveServer, type LiveServer } from './server'

let server: LiveServer
beforeAll(async () => void (server = await startLiveServer({ enforceCsrf: true })))
afterAll(() => server.close())
beforeEach(() => {
  server.clear()
  // A first visit to a cached page: no XSRF-TOKEN yet (scripts can read and expire it; the session cookie stays).
  browserWindow.document.cookie = 'XSRF-TOKEN=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'
})
afterEach(() => {
  Live.stop()
  vi.restoreAllMocks()
})

const $ = (selector: string) => browserWindow.document.querySelector(selector) as unknown as HTMLElement
/** The paths the client fetched, in order. */
function watchFetch(): string[] {
  const paths: string[] = []
  const real = browserWindow.fetch.bind(browserWindow)
  vi.spyOn(browserWindow, 'fetch').mockImplementation((input, init) => {
    paths.push(new URL(String(input instanceof Request ? input.url : input), server.url).pathname)
    return real(input, init)
  })
  return paths
}

test('a client without XSRF-TOKEN asks for a session once, then sends the update with the token', async () => {
  await visit(`${server.url}/browser/cached`)
  const paths = watchFetch()
  Live.start()
  await Live.settled()
  $('#inc').click()
  await Live.settled()
  expect($('#count').textContent).toBe('1')
  expect(paths.filter((path) => path === '/oriel/live/session')).toHaveLength(1)
  expect(server.updates.every((update) => update.headers['x-xsrf-token'] !== undefined)).toBe(true)
})

test('two components share one session request', async () => {
  await visit(`${server.url}/browser/cached`)
  const paths = watchFetch()
  Live.start()
  // The lazy component loads and the counter updates at once.
  $('#inc').click()
  await Live.settled()
  expect($('#count').textContent).toBe('1')
  expect(paths.filter((path) => path === '/oriel/live/session')).toHaveLength(1)
})

test('a visitor with a session makes no session request', async () => {
  await visit(`${server.url}/counter`)
  const paths = watchFetch()
  Live.start()
  $('#inc').click()
  await Live.settled()
  expect($('#count').textContent).toBe('1')
  expect(paths).not.toContain('/oriel/live/session')
})

test('start() takes a sessionUri; a 419 after it still asks to refresh, and asks for no second session', async () => {
  await visit(`${server.url}/browser/cached`)
  const paths = watchFetch()
  const confirm = vi.fn(() => false)
  ;(browserWindow as unknown as { confirm: typeof confirm }).confirm = confirm
  Live.start({ sessionUri: '/nowhere' })
  $('#inc').click()
  await Live.settled()
  expect(paths.filter((path) => path === '/nowhere')).toHaveLength(1)
  expect(confirm).toHaveBeenCalled()
  Live.stop()
  Live.start({ sessionUri: '/oriel/live/session' })
})
