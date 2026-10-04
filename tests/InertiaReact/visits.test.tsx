// First: the browser globals must exist before @inertiajs/core loads.
import { document, visit } from '../InertiaClient/conformance/browser'
import { defineRoutes, route, router } from '@orieljs/inertia-client'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest'
import { startConformanceServer, type ConformanceServer } from '../InertiaClient/conformance/server'
import { waitFor } from '../InertiaClient/conformance/suite'
import { mountApp, unmountApp } from './harness'

let server: ConformanceServer

beforeAll(async () => {
  server = await startConformanceServer()
})
beforeEach(async () => {
  defineRoutes(server.routes)
  await visit(`${server.url}/`)
  await mountApp()
})
afterEach(unmountApp)
afterAll(async () => {
  await server.close()
})

const home = () => document.querySelector('main[data-page="Conformance/Home"]')
const counter = () => Number(document.querySelector('[data-testid="counter"]')!.textContent)

test('a preserveState visit to the same page updates it in place (the component is not remounted)', async () => {
  const before = home()
  const start = counter()
  router.reload({ only: ['counter'] })
  await waitFor(() => expect(counter()).toBe(start + 1))
  expect(home()).toBe(before)
})

test('a plain visit to the same page mounts it again, as Inertia does', async () => {
  const before = home()
  const start = counter()
  router.visit(route('home'))
  await waitFor(() => expect(counter()).toBe(start + 1))
  expect(home()).not.toBe(before)
})
