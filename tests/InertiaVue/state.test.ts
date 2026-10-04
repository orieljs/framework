// First: the browser globals must exist before @inertiajs/core loads.
import { document, visit } from '../InertiaClient/conformance/browser'
import { defineRoutes } from '@orieljs/inertia-client'
import type { HTMLElement } from 'happy-dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { startConformanceServer, type ConformanceServer } from '../InertiaClient/conformance/server'
import { waitFor } from '../InertiaClient/conformance/suite'
import { mountApp, unmountApp } from './mount'
import Home from './pages/state/Home.vue'
import { mounts } from './pages/state/mounts'
import Other from './pages/state/Other.vue'

const pages = { 'Conformance/Home': Home, 'Conformance/Other': Other }
const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const textOf = (id: string) => byTestId(id)?.textContent
const press = (id: string) => byTestId(id)!.click()

let server: ConformanceServer
beforeAll(async () => {
  server = await startConformanceServer()
})
afterAll(async () => {
  await server.close()
})
beforeEach(async () => {
  defineRoutes(server.routes)
  mounts.layout = 0
  mounts.home = 0
  await visit(`${server.url}/`)
  await mountApp(pages)
})
afterEach(() => {
  unmountApp()
})

describe('page state across visits', () => {
  test('a preserveState partial reload updates the props and keeps the page instance', async () => {
    const counter = Number(textOf('counter'))
    press('page-clicks')
    await waitFor(() => expect(textOf('page-clicks')).toBe('1'))
    press('reload-counter')
    await waitFor(() => expect(textOf('counter')).toBe(String(counter + 1)))
    expect(textOf('page-clicks')).toBe('1')
    expect(mounts.home).toBe(1)
  })

  test('a visit without preserveState mounts a fresh page, for the same component too', async () => {
    press('page-clicks')
    await waitFor(() => expect(textOf('page-clicks')).toBe('1'))
    press('visit-home')
    await waitFor(() => expect(mounts.home).toBe(2))
    expect(textOf('page-clicks')).toBe('0')
    press('page-clicks')
    await waitFor(() => expect(textOf('page-clicks')).toBe('1'))
    press('link-other')
    await waitFor(() => expect(textOf('title')).toBe('Other page'))
    press('link-home')
    await waitFor(() => expect(textOf('page-clicks')).toBe('0'))
    expect(mounts.home).toBe(3)
  })

  test('a persistent layout stays mounted, with its state, while the pages inside it change', async () => {
    press('layout-clicks')
    await waitFor(() => expect(textOf('layout-clicks')).toBe('1'))
    press('link-other')
    await waitFor(() => expect(textOf('title')).toBe('Other page'))
    expect(document.querySelector('[data-testid="layout"] [data-page="Conformance/Other"]')).not.toBeNull()
    press('link-home')
    await waitFor(() => expect(document.querySelector('[data-page="Conformance/Home"]')).not.toBeNull())
    expect(textOf('layout-clicks')).toBe('1')
    expect(mounts.layout).toBe(1)
  })
})
