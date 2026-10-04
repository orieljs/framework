// First: the browser globals must exist before @inertiajs/core loads.
import { browserWindow, document } from '../InertiaClient/conformance/browser'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineRoutes } from '@orieljs/inertia-client'
import type { HTMLElement } from 'happy-dom'
import { createInertiaApp, router } from '@orieljs/inertia-svelte'
import { hydrate, mount, unmount } from 'svelte'
import { afterEach, expect, test } from 'vitest'
import { resolvePage } from './app'

/** The server's markup for Conformance/Other, exactly as ssr.test.ts renders it. */
const ssrBody = readFileSync(join(import.meta.dirname, 'fixtures/other.ssr.html'), 'utf8').trimEnd()

let app: Record<string, unknown> | undefined

afterEach(async () => {
  router.cancelAll()
  if (app) await unmount(app)
  app = undefined
})

test('the client hydrates the server markup in place and the page stays interactive', async () => {
  defineRoutes({ home: { uri: '/', methods: ['GET', 'HEAD'] } })
  browserWindow.happyDOM.setURL('http://127.0.0.1/other')
  document.body.innerHTML = ssrBody
  const title = document.querySelector('[data-testid="title"]')
  const link = document.querySelector<HTMLElement>('[data-testid="link-home"]')
  expect(title?.textContent).toBe('Other page')

  // The router has swapped in its first page once 'navigate' fires; that swap must not replace the server's nodes.
  const ready = new Promise<void>((resolve) => {
    const off = router.on('navigate', () => {
      off()
      resolve()
    })
  })
  let hydrated = false
  await createInertiaApp({
    resolve: resolvePage,
    setup({ el, App, props }) {
      // What an SSR app's setup does: hydrate the server-rendered #app, mount otherwise.
      hydrated = el!.dataset.serverRendered === 'true'
      app = hydrated ? hydrate(App, { target: el!, props }) : mount(App, { target: el!, props })
    },
  })

  await ready
  expect(hydrated).toBe(true)
  // Hydration adopted the server's nodes: a mismatch would have cleared #app and mounted new ones.
  expect(document.querySelector('[data-testid="title"]')).toBe(title)
  expect(document.querySelector('[data-testid="link-home"]')).toBe(link)
  expect(document.querySelector('[data-testid="user"]')?.textContent).toBe('Ann')

  // The hydrated Link intercepts the click and visits through the router (cancelled here before any request).
  let visited: string | undefined
  const off = router.on('before', (event) => {
    visited = event.detail.visit.url.pathname
    return false
  })
  link!.click()
  off()
  expect(visited).toBe('/')
})
