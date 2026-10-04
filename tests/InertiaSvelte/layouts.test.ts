// First: the browser globals must exist before @inertiajs/core loads.
import { document, visit } from '../InertiaClient/conformance/browser'
import { defineRoutes } from '@orieljs/inertia-client'
import { createInertiaApp, route, router } from '@orieljs/inertia-svelte'
import type { HTMLElement } from 'happy-dom'
import { mount, unmount } from 'svelte'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest'
import { startConformanceServer, type ConformanceServer } from '../InertiaClient/conformance/server'
import { waitFor } from '../InertiaClient/conformance/suite'
import { resolvePage } from './app'
import Layout from './fixtures/Layout.svelte'

let server: ConformanceServer
let app: Record<string, unknown> | undefined

beforeAll(async () => {
  server = await startConformanceServer()
})
afterAll(async () => {
  await server.close()
})
beforeEach(() => {
  defineRoutes(server.routes)
})
afterEach(async () => {
  router.cancelAll()
  if (app) await unmount(app)
  app = undefined
})

/** Opens `path` and boots the app with Layout as the default layout of every page. */
async function open(path: string): Promise<void> {
  await visit(`${server.url}${path}`)
  const ready = new Promise<void>((resolve) => {
    const off = router.on('navigate', () => {
      off()
      resolve()
    })
  })
  await createInertiaApp({
    resolve: resolvePage,
    layout: () => Layout,
    setup({ el, App, props }) {
      app = mount(App, { target: el!, props })
    },
  })
  await ready
}

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)

test('a layout persists across visits: same element, same state', async () => {
  await open('/')
  const layout = byTestId('layout')
  byTestId('layout-clicks')!.click()
  byTestId('layout-clicks')!.click()
  await waitFor(() => expect(byTestId('layout-clicks')!.textContent).toBe('2'))
  byTestId('link-other')!.click()
  await waitFor(() => expect(byTestId('title')?.textContent).toBe('Other page'))
  expect(byTestId('layout')).toBe(layout)
  expect(byTestId('layout-clicks')!.textContent).toBe('2')
})

test('a preserveState visit keeps the page instance; a plain visit to the same page remounts it', async () => {
  await open('/')
  const first = document.querySelector('[data-page="Conformance/Home"]')
  const counter = Number(byTestId('counter')!.textContent)

  byTestId('reload-counter')!.click()
  await waitFor(() => expect(byTestId('counter')!.textContent).toBe(String(counter + 1)))
  expect(document.querySelector('[data-page="Conformance/Home"]')).toBe(first)

  router.visit(route('home'))
  await waitFor(() => expect(byTestId('counter')!.textContent).toBe(String(counter + 2)))
  expect(document.querySelector('[data-page="Conformance/Home"]')).not.toBe(first)
})
