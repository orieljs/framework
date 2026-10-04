// First: the browser globals must exist before @inertiajs/core loads.
import { browserWindow, document, visit } from '../InertiaClient/conformance/browser'
import { defineRoutes } from '@orieljs/inertia-client'
import { Deferred, router, usePage, WhenVisible } from '@orieljs/inertia-solid'
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest'
import { startConformanceServer, type ConformanceServer } from '../InertiaClient/conformance/server'
import { waitFor } from '../InertiaClient/conformance/suite'
import { mountApp } from './mount'

/** happy-dom's IntersectionObserver never fires: this one is triggered by the test. */
class FakeIntersectionObserver {
  static last: FakeIntersectionObserver | undefined
  target: unknown
  disconnected = false
  constructor(readonly callback: (entries: Array<{ isIntersecting: boolean }>) => void) {
    FakeIntersectionObserver.last = this
  }
  observe(target: unknown) {
    this.target = target
  }
  disconnect() {
    this.disconnected = true
  }
  intersect() {
    this.callback([{ isIntersecting: true }])
  }
}
Object.assign(browserWindow, { IntersectionObserver: FakeIntersectionObserver })

const Home = (props: { counter: number }) => (
  <main data-page="Conformance/Home">
    <WhenVisible params={{ only: ['counter'] }} fallback={<span data-testid="waiting">waiting</span>}>
      <span data-testid="seen">{String(props.counter)}</span>
    </WhenVisible>
  </main>
)
const DeferredPage = (props: { slow?: string }) => (
  <main data-page="Conformance/Deferred">
    <Deferred data="slow" fallback={<span data-testid="slow">loading</span>}>
      <span data-testid="slow">{props.slow}</span>
    </Deferred>
  </main>
)
const FormPage = () => {
  const page = usePage()
  return (
    <main data-page="Conformance/Form">
      <span data-testid="error">{(page.props.errors as Record<string, string>).title ?? ''}</span>
      <WhenVisible params={{ only: ['auth'] }} fallback={<span data-testid="waiting">waiting</span>}>
        <span data-testid="seen">seen</span>
      </WhenVisible>
    </main>
  )
}
const pages = { 'Conformance/Home': Home, 'Conformance/Deferred': DeferredPage, 'Conformance/Form': FormPage }

let server: ConformanceServer
let unmount: (() => void) | undefined

beforeAll(async () => {
  server = await startConformanceServer()
  defineRoutes(server.routes)
})

afterAll(async () => {
  await server.close()
})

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

test('Deferred shows the fallback until the deferred prop arrives', async () => {
  await open('/deferred')
  expect(text('slow')).toBe('loading')
  await waitFor(() => expect(text('slow')).toBe('loaded'))
})

test('WhenVisible reloads its props once its placeholder is visible', async () => {
  await open('/')
  const first = (JSON.parse(document.querySelector('script[data-page="app"]')!.textContent!) as { props: { counter: number } }).props.counter
  expect(text('waiting')).toBe('waiting')
  const observer = FakeIntersectionObserver.last!
  expect((observer.target as { tagName: string }).tagName).toBe('DIV')
  observer.intersect()
  await waitFor(() => expect(text('seen')).toBe(String(first + 1)))
  expect(text('waiting')).toBeUndefined()
  expect(observer.disconnected).toBe(true)
  const requests = server.requests.filter((request) => request.headers['x-inertia'] === 'true')
  expect(requests).toHaveLength(1)
  expect(requests[0]!.headers['x-inertia-partial-data']).toBe('counter')
})

test('a WhenVisible reload keeps the validation errors', async () => {
  await open('/form')
  router.post('/form', { title: '' })
  await waitFor(() => expect(text('error')).not.toBe(''))
  const error = text('error')
  FakeIntersectionObserver.last!.intersect()
  await waitFor(() => expect(text('seen')).toBe('seen'))
  expect(text('error')).toBe(error)
})
