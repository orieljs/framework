// First: the browser globals, before anything loads @inertiajs/core.
import { browserWindow, document } from '../InertiaClient/conformance/browser'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { makeNavApp, navPage, navState } from './support/navApp'
import { buildDevClient, buildSsr, removeApp } from './support/ssr'
import { startSsrBundle } from './support/ssrServer'

// React's development build reports a server/client difference (an attribute it can't patch) through console.error.
let app: string
let body: string
let client: string

beforeAll(async () => {
  app = makeNavApp('react')
  const server = await startSsrBundle(await buildSsr(app, 'react'))
  try {
    body = (await server.render(navPage('/other'))).body
  } finally {
    await server.close()
  }
  client = await buildDevClient(app, 'react')
}, 120_000)
afterAll(() => removeApp(app))

test('an active link rendered on the server hydrates in the browser at the same URL, unchanged', async () => {
  expect(navState(body)).toEqual({ active: true, current: 'other' })
  browserWindow.history.replaceState(null, '', '/other')
  document.body.innerHTML = body
  const root = document.getElementById('app')!
  const rendered = [...root.querySelectorAll('*')]
  const errors: unknown[][] = []
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => void errors.push(args))
  try {
    await import(pathToFileURL(client).href)
    await vi.waitFor(() => expect(document.documentElement.hasAttribute('data-hydrated')).toBe(true))
  } finally {
    vi.restoreAllMocks()
  }
  expect(errors).toEqual([])
  const hydrated = [...root.querySelectorAll('*')]
  expect(hydrated).toHaveLength(rendered.length)
  hydrated.forEach((node, index) => expect(node, `element ${index} (${node.tagName})`).toBe(rendered[index]))
  expect(navState(root.innerHTML)).toEqual({ active: true, current: 'other' })
}, 60_000)
