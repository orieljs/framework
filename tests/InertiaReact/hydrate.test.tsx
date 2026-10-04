// First: the browser globals must exist before @inertiajs/core loads.
import { browserWindow, document, visit } from '../InertiaClient/conformance/browser'
import type { Page } from '@inertiajs/core'
import { defineRoutes } from '@orieljs/inertia-client'
import { renderToString } from 'react-dom/server'
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest'
import { startConformanceServer, type ConformanceServer } from '../InertiaClient/conformance/server'
import { mountApp, recoverableErrors, unmountApp } from './harness'

let server: ConformanceServer

beforeAll(async () => {
  server = await startConformanceServer()
  defineRoutes(server.routes)
})
afterEach(async () => {
  vi.restoreAllMocks()
  await unmountApp()
})
afterAll(async () => {
  await server.close()
})

/** Renders `page` the way the SSR entry does: createInertiaApp without a window returns the render function. */
async function serverRender(page: Page): Promise<string> {
  const scope = globalThis as Record<string, unknown>
  const window = scope.window
  delete scope.window
  try {
    vi.resetModules()
    const app = await import('./app')
    const render = await app.createInertiaApp({ resolve: (name) => app.pages[name]! })
    if (typeof render !== 'function') throw new Error('Expected the server render function.')
    return (await render(page, renderToString)).body
  } finally {
    scope.window = window
  }
}

test('the client hydrates the server-rendered page without re-rendering it', async () => {
  await visit(`${server.url}/`)
  const script = document.querySelector('script[data-page="app"]')!
  const page = JSON.parse(script.textContent!) as Page
  document.body.innerHTML = await serverRender(page)
  const main = document.querySelector('main[data-page="Conformance/Home"]')
  expect(main).not.toBeNull()
  expect(document.querySelector('#app')!.getAttribute('data-server-rendered')).toBe('true')

  const errors = vi.spyOn(console, 'error')
  await mountApp()
  // The router's navigate event fires once the root has hydrated, before anything inside a Suspense or lazy boundary
  // does; wait for those passes too before asserting.
  await new Promise((resolve) => setTimeout(resolve, 100))
  expect(recoverableErrors).toEqual([])
  expect(errors).not.toHaveBeenCalled()
  // Hydration keeps the server's nodes; a mismatch makes React render the tree again on the client.
  expect(document.querySelector('main[data-page="Conformance/Home"]')).toBe(main)
  expect(browserWindow.location.pathname).toBe('/')
})
