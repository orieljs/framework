// First: the browser globals must exist before @inertiajs/core loads.
import { browserWindow, document } from '../InertiaClient/conformance/browser'
import type { Page as CorePage, SharedPageProps } from '@inertiajs/core'
import { createInertiaApp } from '@orieljs/inertia-vue'
import type { HTMLElement } from 'happy-dom'
import { renderToString } from 'vue/server-renderer'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { waitFor } from '../InertiaClient/conformance/suite'
import { mountApp, unmountApp } from './mount'
import Show from './pages/ssr/Show.vue'

const pages = { 'Posts/Show': Show }
/** A page as the server sends it: page.test-d.ts generates this program's shared props (auth), which the official types now carry. */
type Page = CorePage<SharedPageProps>

const page: Page = {
  component: 'Posts/Show',
  props: { post: { title: 'Hello' }, auth: { user: null }, errors: {} },
  url: '/posts/1',
  version: 'v1',
  rescuedProps: [],
  rememberedState: {},
  flash: {},
}

/** Renders the page as the SSR bundle does: with no `window`, the way the Node SSR server runs. */
async function serverRender(current: Page): Promise<string> {
  const scope = globalThis as { window?: unknown }
  const window = scope.window
  delete scope.window
  try {
    const render = await createInertiaApp({ resolve: (name) => pages[name as keyof typeof pages] as never })
    return (await render!(current, renderToString)).body
  } finally {
    scope.window = window
  }
}

/** Server-renders the page into the document, as the first response does. */
async function loadServerRendered(): Promise<void> {
  browserWindow.happyDOM.setURL(`http://127.0.0.1${page.url}`)
  document.body.innerHTML = await serverRender(page)
}

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!
const hydrationWarnings = (spies: Array<{ mock: { calls: unknown[][] } }>) =>
  spies.flatMap((spy) => spy.mock.calls).filter((call) => String(call[0]).includes('Hydration'))

afterEach(() => {
  unmountApp()
  vi.restoreAllMocks()
})

describe('hydration', () => {
  test('the client hydrates the server-rendered markup: same nodes, no mismatch, interactive', async () => {
    await loadServerRendered()
    const title = byTestId('title')
    const spies = [vi.spyOn(console, 'warn').mockImplementation(() => {}), vi.spyOn(console, 'error').mockImplementation(() => {})]
    await mountApp(pages)
    expect(hydrationWarnings(spies)).toEqual([])
    expect(byTestId('title')).toBe(title)
    await waitFor(() => expect(document.title).toBe('Hello'))
    byTestId('likes').click()
    await waitFor(() => expect(byTestId('likes').textContent).toBe('1'))
  })

  test('markup that differs from what the client renders is reported', async () => {
    await loadServerRendered()
    byTestId('title').textContent = 'Changed'
    const spies = [vi.spyOn(console, 'warn').mockImplementation(() => {}), vi.spyOn(console, 'error').mockImplementation(() => {})]
    await mountApp(pages)
    expect(hydrationWarnings(spies)).not.toEqual([])
  })
})
