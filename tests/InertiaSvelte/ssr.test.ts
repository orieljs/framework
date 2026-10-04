// @vitest-environment node
// The server side: no browser globals, and the Svelte plugin compiles the pages for SSR (the 'ssr' Vite environment).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Page } from '@inertiajs/core'
import coreCreateServer from '@inertiajs/core/server'
import { defineRoutes } from '@orieljs/inertia-client'
import { createInertiaApp } from '@orieljs/inertia-svelte'
import createServer from '@orieljs/inertia-svelte/server'
import { render } from 'svelte/server'
import { beforeAll, describe, expect, test } from 'vitest'
import { resolvePage } from './app'

const otherPage = {
  component: 'Conformance/Other',
  props: { title: 'Other page', auth: { user: { name: 'Ann' } }, errors: {} },
  url: '/other',
  version: '1',
  flash: {},
} as unknown as Page

/**
 * The exact SSR output for otherPage; hydrate.test.ts hydrates this markup in the browser.
 *
 * Svelte's hydration markers change between Svelte versions. If an upgrade changes them, this test fails first:
 * copy the new body into fixtures/other.ssr.html; hydrate.test.ts checks the new markup still hydrates in place.
 */
const expectedBody = readFileSync(join(import.meta.dirname, 'fixtures/other.ssr.html'), 'utf8').trimEnd()

describe('server-side rendering', () => {
  beforeAll(() => {
    defineRoutes({ home: { uri: '/', methods: ['GET', 'HEAD'] } })
  })

  test('createInertiaApp without a page returns the render function the SSR entry calls', async () => {
    expect(typeof window).toBe('undefined')
    const renderPage = await createInertiaApp({ resolve: resolvePage })
    expect(renderPage).toBeTypeOf('function')
  })

  test('a page renders inside #app, after the page script the client boots from', async () => {
    const renderPage = (await createInertiaApp({ resolve: resolvePage }))!
    const { body } = await renderPage(otherPage, render)
    expect(body).toMatch(/^<script data-page="app" type="application\/json">\{"component":"Conformance\\\/Other",/)
    expect(body).toContain('<div data-server-rendered="true" id="app">')
    expect(body).toContain('<span data-testid="title">Other page</span>')
    expect(body).toContain('<a data-testid="link-home" href="/">')
    expect(body).toBe(expectedBody)
  })

  test('<svelte:head> content goes into head', async () => {
    const renderPage = (await createInertiaApp({ resolve: resolvePage }))!
    const { head } = await renderPage(otherPage, render)
    expect(head.join('')).toContain('<title>Other page</title>')
  })

  test('./server is the official SSR server (createServer from @inertiajs/core/server)', () => {
    expect(createServer).toBe(coreCreateServer)
  })
})
