// First: the browser globals must exist before @inertiajs/core loads.
import { document, visit } from '../InertiaClient/conformance/browser'
import { defineRoutes } from '@orieljs/inertia-client'
import { Head, router } from '@orieljs/inertia-solid'
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest'
import { startConformanceServer, type ConformanceServer } from '../InertiaClient/conformance/server'
import { waitFor } from '../InertiaClient/conformance/suite'
import { mountApp } from './mount'

const Home = (props: { counter: number }) => (
  <main data-page="Conformance/Home">
    <Head title="Home">
      <meta name="description" content={`Counter ${props.counter}`} head-key="description" />
    </Head>
  </main>
)
const Other = () => <main data-page="Conformance/Other" />
const pages = { 'Conformance/Home': Home, 'Conformance/Other': Other }

let server: ConformanceServer
let unmount: (() => void) | undefined

beforeAll(async () => {
  server = await startConformanceServer()
  defineRoutes(server.routes)
})

afterAll(async () => {
  await server.close()
})

afterEach(() => {
  unmount?.()
  unmount = undefined
})

const description = () => document.head.querySelector('meta[name="description"]')

test('Head sets the title through the title callback and the tags, and follows the props', async () => {
  await visit(`${server.url}/`)
  const first = (JSON.parse(document.querySelector('script[data-page="app"]')!.textContent!) as { props: { counter: number } }).props.counter
  unmount = await mountApp(pages, { title: (title) => `${title} - Oriel` })
  await waitFor(() => expect(document.title).toBe('Home - Oriel'))
  await waitFor(() => expect(description()?.getAttribute('content')).toBe(`Counter ${first}`))
  expect(description()!.getAttribute('data-inertia')).toBe('description')
  expect(description()!.hasAttribute('head-key')).toBe(false)

  router.reload({ only: ['counter'] })
  await waitFor(() => expect(description()?.getAttribute('content')).toBe(`Counter ${first + 1}`))

  router.visit('/other')
  await waitFor(() => expect(document.querySelector('[data-page="Conformance/Other"]')).not.toBeNull())
  await waitFor(() => expect(description()).toBeNull())
})
