// First: the browser globals must exist before @inertiajs/core loads (the hydration test runs the client app).
import { document, visit } from '../InertiaClient/conformance/browser'
import { getInitialPageFromDOM, type Page } from '@inertiajs/core'
import { defineRoutes } from '@orieljs/inertia-client'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { startConformanceServer, type ConformanceServer } from '../InertiaClient/conformance/server'
import { waitFor } from '../InertiaClient/conformance/suite'
import { mountApp } from './mount'
import { pages } from './ssr/pages'
import { ssrRenderer } from './ssr/render'

let renderer: Awaited<ReturnType<typeof ssrRenderer>>
let server: ConformanceServer

beforeAll(async () => {
  ;[renderer, server] = await Promise.all([ssrRenderer(), startConformanceServer()])
  // The route table lives on globalThis: the server-built pages' route() reads it too.
  defineRoutes(server.routes)
})

afterAll(async () => {
  await Promise.all([renderer.close(), server.close()])
})

/** Every node under `root` (elements, text, comments), in document order. */
function nodesUnder(root: Element): Node[] {
  const nodes: Node[] = []
  const walker = window.document.createTreeWalker(root, NodeFilter.SHOW_ALL)
  while (walker.nextNode() !== null) nodes.push(walker.currentNode)
  return nodes
}

/**
 * Records what reports an error until restore(): console.error, and reportError on window and on globalThis (Bun
 * reports errors through it). Where a runtime has no reportError, a recording one stands in for the time.
 */
function recordErrors(): { calls: unknown[][]; restore(): void } {
  const calls: unknown[][] = []
  const record = (...args: unknown[]) => void calls.push(args)
  const consoleError = vi.spyOn(console, 'error').mockImplementation(record)
  const restores = [() => consoleError.mockRestore()]
  for (const target of new Set([window, globalThis]) as Set<{ reportError?: (error: unknown) => void }>) {
    if (typeof target.reportError === 'function') {
      const spy = vi.spyOn(target as { reportError: (error: unknown) => void }, 'reportError').mockImplementation(record)
      restores.push(() => spy.mockRestore())
    } else {
      target.reportError = record
      restores.push(() => delete target.reportError)
    }
  }
  return { calls, restore: () => restores.forEach((restore) => restore()) }
}

const macrotask = () => new Promise((resolve) => setTimeout(resolve, 0))

/** The page the Oriel server sends for `path` (its page script), as an SSR request would carry it. */
async function pageFor(path: string): Promise<Page> {
  await visit(`${server.url}${path}`)
  return getInitialPageFromDOM<Page>('app')!
}

test('the SSR entry renders a page to the page script and server-rendered markup', async () => {
  const { head, body } = await renderer.render(await pageFor('/other'))
  expect(body).toMatch(/^<script data-page="app" type="application\/json">.*<\/script><div data-server-rendered="true" id="app">/)
  // The layout, with the page props.
  expect(body).toMatch(/<div [^>]*data-testid="site-layout"[^>]*><header>Signed in as .*?Ann/)
  expect(body).toMatch(/<span data-testid="title"[^>]*>Other page<\/span>/)
  expect(body).toMatch(/<span data-testid="user"[^>]*>Ann<\/span>/)
  expect(body).toMatch(/<a [^>]*href="\/"[^>]*>Home<\/a>/)
  expect(head).toContain('<title data-inertia="">Other page</title>')
  expect(head).toContain('<meta data-inertia="" name="description" content="About Other page">')
  expect(head.at(-1)).toContain('window._$HY')
})

test('a Link renders its class exactly as given, with no class attribute when it has none', async () => {
  const { body } = await renderer.render({ ...(await pageFor('/other')), component: 'Ssr/Links' })
  expect(body).toMatch(/<a [^>]*class="nav-link"[^>]*>Dashboard<\/a>/)
  expect(body).toMatch(/<button [^>]*class="btn btn-secondary"[^>]*>Log out<\/button>/)
  expect(body).toMatch(/<a [^>]*href="\/plain"[^>]*>Plain<\/a>/)
  expect(body).not.toMatch(/<a [^>]*class="[^"]*"[^>]*>Plain<\/a>/)
})

test('usePoll, usePrefetch, useRemember, InfiniteScroll and Form render on the server', async () => {
  const { body } = await renderer.render({ ...(await pageFor('/other')), component: 'Ssr/Helpers' })
  expect(body).toMatch(/<p data-testid="state"[^>]*>true false 2<\/p>/)
  expect(body).toMatch(/<div[^>]*><\/div><div [^>]*class="list"[^>]*><p[^>]*>Item<\/p><\/div><div[^>]*><\/div>/)
  expect(body).toMatch(/<form [^>]*class="form"[^>]*action="\/form"[^>]*method="post"[^>]*><input [^>]*name="title"[^>]*aria-invalid="false"/)
})

test('head tags reach the SSR head as written: `$&` in a head-key, `>` in an attribute value', async () => {
  const { head } = await renderer.render({ ...(await pageFor('/other')), component: 'Ssr/HeadTags' })
  expect(head).toContain('<meta data-inertia="title-$&amp;-$1" property="og:title" content="Other">')
  expect(head).toContain('<meta data-inertia="description" name="description" content="a > b">')
})

test('the browser hydrates the server markup: every node kept, no errors, and the layout persists across a visit', async () => {
  const page = await pageFor('/other')
  const { body } = await renderer.render(page)
  document.getElementById('app')!.remove()
  document.querySelector('script[data-page="app"]')!.remove()
  document.body.insertAdjacentHTML('beforeend', body)
  // What generateHydrationScript() installs in a real page (happy-dom runs no scripts here).
  Object.assign(globalThis, { _$HY: { events: [], completed: new WeakSet(), r: {}, fe() {} } })
  const app = window.document.getElementById('app')!
  const rendered = nodesUnder(app)
  const layout = app.querySelector('[data-testid="site-layout"]')

  // Solid's production build quietly recreates a node it cannot claim: identity is the signal, plus any report.
  const errors = recordErrors()
  let unmount = () => {}
  try {
    unmount = await mountApp(pages)
    await macrotask()
    await macrotask()
  } finally {
    errors.restore()
  }
  try {
    expect(errors.calls).toEqual([])
    const hydrated = nodesUnder(app)
    expect(hydrated).toHaveLength(rendered.length)
    hydrated.forEach((node, index) => expect(node, `node ${index} (${node.nodeName})`).toBe(rendered[index]))
    for (const testId of ['site-layout', 'title', 'user', 'link-home']) {
      expect(app.querySelectorAll(`[data-testid="${testId}"]`), testId).toHaveLength(1)
    }
    expect(app.querySelector('[data-testid="title"]')!.textContent).toBe('Other page')

    // Head renders its tags after hydration (the server sent none in the body).
    await waitFor(() => expect(document.head.querySelector('meta[name="description"]')?.getAttribute('content')).toBe('About Other page'))

    ;(app.querySelector('[data-testid="link-home"]') as HTMLElement).click()
    await waitFor(() => expect(app.querySelector('[data-page="Conformance/Home"]')).not.toBeNull())
    expect(app.querySelector('[data-testid="site-layout"]')).toBe(layout)
  } finally {
    unmount()
  }
})
