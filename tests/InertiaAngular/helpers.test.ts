// First: the browser globals must exist before @inertiajs/core loads.
import { browserWindow, document, visit } from '../InertiaClient/conformance/browser'
// Angular's own packages ship partial declarations: @angular/compiler links them at runtime under Vitest.
import '@angular/compiler'
import { ChangeDetectionStrategy, Component, input, type ApplicationRef } from '@angular/core'
import { defineRoutes } from '@orieljs/inertia-client'
import { createInertiaApp, Head, router, usePoll, usePrefetch, useRemember, type PageComponent } from '@orieljs/inertia-angular'
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest'
import { startConformanceServer, type ConformanceServer } from '../InertiaClient/conformance/server'
import { waitFor } from '../InertiaClient/conformance/suite'

/** What the pages' helpers gave them, for the tests to drive. */
const handles: { poll?: ReturnType<typeof usePoll>; prefetch?: ReturnType<typeof usePrefetch>; count?: ReturnType<typeof useRemember<number>> } = {}

@Component({
  selector: 'helpers-home',
  imports: [Head],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <o-head [title]="'Counter ' + counter()">
      <meta name="description" [attr.content]="'Counted ' + counter()" head-key="description" />
    </o-head>
    <main data-page="Conformance/Home">
      <span data-testid="counter">{{ counter() }}</span>
      <span data-testid="polling">{{ poll.polling ? 'on' : 'off' }}</span>
      <span data-testid="count">{{ count() }}</span>
    </main>
  `,
})
class HomePage {
  readonly counter = input.required<number>()
  readonly poll = (handles.poll = usePoll(40, { only: ['counter'] }, { autoStart: false }))
  readonly prefetch = (handles.prefetch = usePrefetch())
  readonly count = (handles.count = useRemember(0, 'Home/count'))
}

@Component({
  selector: 'helpers-other',
  imports: [Head],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <o-head title="Other"><meta name="description" content="The other page" head-key="description" /></o-head>
    <main data-page="Conformance/Other"><span data-testid="prefetched">{{ prefetch.isPrefetched ? 'yes' : 'no' }}</span></main>
  `,
})
class OtherPage {
  readonly prefetch = (handles.prefetch = usePrefetch())
}

@Component({
  selector: 'helpers-plain',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<main data-page="Conformance/Deferred"></main>`,
})
class PlainPage {}

const pages: Record<string, PageComponent> = { 'Conformance/Home': HomePage, 'Conformance/Other': OtherPage, 'Conformance/Deferred': PlainPage }

let server: ConformanceServer
let app: ApplicationRef | undefined

beforeAll(async () => {
  server = await startConformanceServer()
  defineRoutes(server.routes)
})
afterAll(() => server.close())
afterEach(() => {
  router.cancelAll()
  app?.destroy()
  app = undefined
})

const text = (testId: string) => document.querySelector(`[data-testid="${testId}"]`)?.textContent?.trim()
const shown = (page: string) => document.querySelector(`main[data-page="${page}"]`) !== null

async function open(path: string, prepare: () => void = () => undefined): Promise<void> {
  await visit(`${server.url}${path}`)
  prepare()
  const ready = new Promise<void>((resolve) => {
    const off = router.on('navigate', () => {
      off()
      resolve()
    })
  })
  app = await createInertiaApp({ resolve: (name) => pages[name]!, progress: false, title: (title) => (title === '' ? 'App' : `${title} – App`) })
  await ready
  await app.whenStable()
  server.clear()
}

test('usePoll reloads on an interval once started, until stopped; polling tells which', async () => {
  await open('/')
  const start = Number(text('counter'))
  expect(text('polling')).toBe('off')
  handles.poll!.start()
  await waitFor(() => expect(text('polling')).toBe('on'))
  await waitFor(() => expect(Number(text('counter'))).toBeGreaterThanOrEqual(start + 2))
  handles.poll!.stop()
  await waitFor(() => expect(text('polling')).toBe('off'))
  const stopped = Number(text('counter'))
  await new Promise((resolve) => setTimeout(resolve, 150))
  expect(Number(text('counter'))).toBeLessThanOrEqual(stopped + 1)
  expect(server.requests.every((request) => request.headers['x-inertia-partial-data'] === 'counter')).toBe(true)
})

test("usePoll's polls stop with the component", async () => {
  await open('/')
  handles.poll!.start()
  router.visit('/deferred')
  await waitFor(() => expect(shown('Conformance/Deferred')).toBe(true))
  server.clear()
  await new Promise((resolve) => setTimeout(resolve, 150))
  // A poll that outlived its page would reload the current URL (now /deferred) for `counter`.
  expect(router.activePolls).toBe(0)
  expect(server.requests.filter((request) => request.headers['x-inertia-partial-data'] === 'counter')).toHaveLength(0)
})

test('usePrefetch tells whether the current page came from a prefetch, and when; flush() forgets it', async () => {
  await open('/')
  expect([handles.prefetch!.isPrefetched, handles.prefetch!.isPrefetching, handles.prefetch!.lastUpdatedAt]).toEqual([false, false, null])
  router.prefetch('/other', { method: 'get' }, { cacheFor: 10_000 })
  await waitFor(() => expect(router.getCached('/other', { method: 'get' })).not.toBeNull())
  router.visit('/other')
  await waitFor(() => expect(text('prefetched')).toBe('yes'))
  expect(typeof handles.prefetch!.lastUpdatedAt).toBe('number')
  handles.prefetch!.flush()
  expect(router.getCached('/other', { method: 'get' })).toBeNull()
})

test('useRemember is a signal kept in the history entry: back on the page, it starts from it', async () => {
  await open('/')
  handles.count!.set(5)
  await waitFor(() => expect(text('count')).toBe('5'))
  await waitFor(() => expect((window.history.state as { page: { rememberedState: Record<string, unknown> } }).page.rememberedState['Home/count']).toBe(5))
  const home = window.history.state as unknown
  router.visit('/other')
  await waitFor(() => expect(shown('Conformance/Other')).toBe(true))
  // What the browser does on back: the URL changes, then popstate fires with that entry's state.
  browserWindow.happyDOM.setURL(`${server.url}/`)
  window.dispatchEvent(new window.PopStateEvent('popstate', { state: home }))
  await waitFor(() => expect(text('count')).toBe('5'))
})

test("Head sets the page's title (through the title callback) and head tags; the next page's replace them", async () => {
  await open('/')
  const counter = text('counter')
  await waitFor(() => expect(document.title).toBe(`Counter ${counter} – App`))
  const description = () => document.head.querySelector('meta[name="description"]')
  await waitFor(() => expect(description()?.getAttribute('content')).toBe(`Counted ${counter}`))
  expect(description()?.getAttribute('data-inertia')).toBe('description')
  expect(document.head.querySelectorAll('title')).toHaveLength(1)
  router.reload({ only: ['counter'] })
  await waitFor(() => expect(description()?.getAttribute('content')).toBe(`Counted ${Number(counter) + 1}`))
  router.visit('/other')
  await waitFor(() => expect(document.title).toBe('Other – App'))
  await waitFor(() => expect(description()?.getAttribute('content')).toBe('The other page'))
  expect(document.head.querySelectorAll('meta[name="description"]')).toHaveLength(1)
  router.visit('/deferred')
  await waitFor(() => expect(description()).toBeNull())
  expect(document.title).toBe('App')
})

test('an app whose pages never use <o-head> keeps the title it had', async () => {
  await open('/deferred', () => (document.title = 'Server title'))
  await new Promise<void>((resolve) => router.reload({ onFinish: () => resolve() }))
  await app!.whenStable()
  expect(shown('Conformance/Deferred')).toBe(true)
  expect(document.title).toBe('Server title')
  expect(document.head.querySelectorAll('title')).toHaveLength(1)
  expect(document.head.querySelector('[data-inertia]')).toBeNull()
})
