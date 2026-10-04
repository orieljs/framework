import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { buildSsr, makeApp, OTHER_PAGE, removeApp, startSsrServer, type SsrFramework, type SsrServer } from './support/ssr'

let app: string | undefined
let server: SsrServer | undefined
afterEach(async () => {
  await server?.close()
  if (app !== undefined) removeApp(app)
  server = undefined
  app = undefined
})

/** Builds the adapter's app with `vite build --ssr`, starts the bundle as the SSR server and renders /other. */
async function renderOther(framework: SsrFramework): Promise<{ head: string[]; body: string; bundle: string }> {
  app = makeApp(framework)
  const bundle = await buildSsr(app, framework)
  server = await startSsrServer(bundle)
  return { ...(await server.render(OTHER_PAGE)), bundle: readFileSync(bundle, 'utf8') }
}

/** The page script the client boots from, parsed back. */
function pageScript(body: string): unknown {
  const match = /^<script data-page="app" type="application\/json">(.*?)<\/script>/.exec(body)
  expect(match, body).not.toBeNull()
  return JSON.parse(match![1]!)
}

describe.each(['react', 'vue', 'svelte', 'solid'] as const)('%s', (framework) => {
  test('vite build --ssr through @orieljs/vite renders a page in the SSR server', async () => {
    // The bundle started Inertia's SSR server itself (the adapter's ./server export, under import.meta.env.PROD).
    const { body } = await renderOther(framework)
    expect(pageScript(body)).toEqual(OTHER_PAGE)
    expect(body).toContain('<div data-server-rendered="true" id="app">')
    expect(body).toMatch(/<span data-testid="title"[^>]*>Other page<\/span>/)
    expect(body).toMatch(/<span data-testid="user"[^>]*>Ann<\/span>/)
    expect(body).toMatch(/<a [^>]*href="\/"[^>]*>/)
  }, 120_000)
})

test('the Svelte bundle renders exactly what the in-process SSR test renders', async () => {
  const { body } = await renderOther('svelte')
  expect(body).toBe(readFileSync(join(import.meta.dirname, '..', 'InertiaSvelte', 'fixtures', 'other.ssr.html'), 'utf8').trimEnd())
}, 120_000)

test('the Solid bundle keeps solid-js external (one copy, the server build) and sends the head', async () => {
  const { head, bundle } = await renderOther('solid')
  expect(bundle).toMatch(/from "solid-js\/web"/)
  expect(bundle).not.toMatch(/function createRoot\(/)
  expect(head).toContain('<title data-inertia="">Other page</title>')
  expect(head.at(-1)).toContain('window._$HY')
}, 120_000)
