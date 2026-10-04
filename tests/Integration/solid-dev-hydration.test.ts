import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { buildDevClient, devSsrRenderer, makeApp, OTHER_PAGE, removeApp } from './support/ssr'

// Solid's development browser build throws on a hydration node it can't claim, where the production build (the one
// the inertia-solid project runs) recreates it silently. This hydrates dev-SSR markup with the dev build, as `vite dev`
// serves an app.
let app: string
let ssr: { head: string[]; body: string }
let client: string

beforeAll(async () => {
  app = makeApp('solid')
  const renderer = await devSsrRenderer(app, 'solid')
  try {
    ssr = await renderer.render(OTHER_PAGE)
  } finally {
    await renderer.close()
  }
  client = await buildDevClient(app, 'solid')
}, 120_000)
afterAll(() => removeApp(app))

test('the dev SSR server renders with the server build of solid-js', () => {
  expect(ssr.body).toContain('<div data-server-rendered="true" id="app">')
  // Hydration keys: the hydratable server output of solid-js/web's server build, not its browser build.
  expect(ssr.body).toMatch(/<main data-hk="[^"]+" data-page="Conformance\/Other">/)
  expect(ssr.body).toContain('<span data-testid="title">Other page</span>')
  expect(ssr.head.at(-1)).toContain('window._$HY')
})

test('the client bundle carries the development build of solid-js', () => {
  expect(readFileSync(client, 'utf8')).toContain('Unable to find DOM nodes for hydration key')
})

test('the development build hydrates the server markup: every node kept, no errors, Head applied', async () => {
  const { document } = await import('../InertiaClient/conformance/browser')
  document.body.innerHTML = ssr.body
  // What generateHydrationScript() installs in a real page (happy-dom runs no inline scripts here).
  Object.assign(globalThis, { _$HY: { events: [], completed: new WeakSet(), r: {}, fe() {} } })
  const root = document.getElementById('app')!
  const rendered = [...root.querySelectorAll('*')]
  const errors: unknown[][] = []
  const record = (...args: unknown[]) => void errors.push(args)
  vi.spyOn(console, 'error').mockImplementation(record)
  const unhandled = (error: unknown) => record(error)
  process.on('unhandledRejection', unhandled)
  try {
    await import(pathToFileURL(client).href)
    await vi.waitFor(() => expect(document.head.querySelector('meta[name="description"]')?.getAttribute('content')).toBe('About Other page'))
  } finally {
    process.off('unhandledRejection', unhandled)
    vi.restoreAllMocks()
  }
  expect(errors).toEqual([])
  const hydrated = [...root.querySelectorAll('*')]
  expect(hydrated).toHaveLength(rendered.length)
  hydrated.forEach((node, index) => expect(node, `element ${index} (${node.tagName})`).toBe(rendered[index]))
  expect(document.title).toBe('Other page')
}, 60_000)
