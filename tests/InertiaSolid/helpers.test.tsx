// First: the browser globals must exist before @inertiajs/core loads.
import { browserWindow, document, visit } from '../InertiaClient/conformance/browser'
import { defineRoutes } from '@orieljs/inertia-client'
import { router, usePoll, usePrefetch, useRemember } from '@orieljs/inertia-solid'
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest'
import { startConformanceServer, type ConformanceServer } from '../InertiaClient/conformance/server'
import { waitFor } from '../InertiaClient/conformance/suite'
import { mountApp } from './mount'

/** What the helpers gave the page, for the tests to drive. */
const handles: { poll?: ReturnType<typeof usePoll>; prefetch?: ReturnType<typeof usePrefetch>; remembered?: ReturnType<typeof useRemember<number>> } = {}

const Home = (props: { counter: number }) => {
  handles.poll = usePoll(40, { only: ['counter'] }, { autoStart: false })
  handles.prefetch = usePrefetch()
  handles.remembered = useRemember(0, 'Home/count')
  const [count] = handles.remembered
  return (
    <main data-page="Conformance/Home">
      <span data-testid="counter">{props.counter}</span>
      <span data-testid="polling">{handles.poll.polling ? 'on' : 'off'}</span>
      <span data-testid="prefetched">{handles.prefetch.isPrefetched ? 'yes' : 'no'}</span>
      <span data-testid="count">{count()}</span>
    </main>
  )
}
const Other = () => {
  handles.prefetch = usePrefetch()
  return (
    <main data-page="Conformance/Other">
      <span data-testid="prefetched">{handles.prefetch.isPrefetched ? 'yes' : 'no'}</span>
    </main>
  )
}
const pages = { 'Conformance/Home': Home, 'Conformance/Other': Other }

let server: ConformanceServer
let unmount: (() => void) | undefined

beforeAll(async () => {
  server = await startConformanceServer()
  defineRoutes(server.routes)
})
afterAll(() => server.close())
afterEach(() => {
  unmount?.()
  unmount = undefined
})

const text = (testId: string) => document.querySelector(`[data-testid="${testId}"]`)?.textContent

async function open(path: string) {
  await visit(`${server.url}${path}`)
  unmount = await mountApp(pages)
  server.clear()
}

test('usePoll reloads on an interval once started, until stopped; polling tells which', async () => {
  await open('/')
  const start = Number(text('counter'))
  expect(text('polling')).toBe('off')
  handles.poll!.start()
  expect(text('polling')).toBe('on')
  await waitFor(() => expect(Number(text('counter'))).toBeGreaterThanOrEqual(start + 2))
  handles.poll!.stop()
  expect(text('polling')).toBe('off')
  const stopped = Number(text('counter'))
  await new Promise((resolve) => setTimeout(resolve, 150))
  expect(Number(text('counter'))).toBeLessThanOrEqual(stopped + 1)
  expect(server.requests.every((request) => request.headers['x-inertia-partial-data'] === 'counter')).toBe(true)
})

test("usePoll's polls stop with the component", async () => {
  await open('/')
  handles.poll!.start()
  unmount!()
  unmount = undefined
  server.clear()
  await new Promise((resolve) => setTimeout(resolve, 150))
  expect(server.requests).toHaveLength(0)
})

test('usePrefetch tells whether the current page came from a prefetch, and when; flush() forgets it', async () => {
  await open('/')
  expect([text('prefetched'), handles.prefetch!.isPrefetching, handles.prefetch!.lastUpdatedAt]).toEqual(['no', false, null])
  router.prefetch('/other', { method: 'get' }, { cacheFor: 10_000 })
  await waitFor(() => expect(router.getCached('/other', { method: 'get' })).not.toBeNull())
  router.visit('/other')
  await waitFor(() => expect(document.querySelector('main[data-page="Conformance/Other"]')).not.toBeNull())
  expect(text('prefetched')).toBe('yes')
  expect(typeof handles.prefetch!.lastUpdatedAt).toBe('number')
  handles.prefetch!.flush()
  expect(router.getCached('/other', { method: 'get' })).toBeNull()
})

test('useRemember keeps its state in the history entry: back on the page, it starts from it', async () => {
  await open('/')
  const [, setCount] = handles.remembered!
  setCount(5)
  expect(text('count')).toBe('5')
  await waitFor(() => expect((window.history.state as { page: { rememberedState: Record<string, unknown> } }).page.rememberedState['Home/count']).toBe(5))
  const home = window.history.state as unknown
  router.visit('/other')
  await waitFor(() => expect(document.querySelector('main[data-page="Conformance/Other"]')).not.toBeNull())
  // What the browser does on back: the URL changes, then popstate fires with that entry's state.
  browserWindow.happyDOM.setURL(`${server.url}/`)
  window.dispatchEvent(new window.PopStateEvent('popstate', { state: home }))
  await waitFor(() => expect(text('count')).toBe('5'))
})
