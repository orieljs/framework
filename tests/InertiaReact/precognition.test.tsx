// First: the browser globals must exist before @inertiajs/core loads.
import { browserWindow, document, visit } from '../InertiaClient/conformance/browser'
import { defineRoutes } from '@orieljs/inertia-client'
import { act } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { startConformanceServer, type ConformanceServer } from '../InertiaClient/conformance/server'
import { waitFor } from '../InertiaClient/conformance/suite'
import { mountApp, unmountApp } from './harness'

let server: ConformanceServer

beforeAll(async () => {
  server = await startConformanceServer()
  // laravel-precognition sends with fetch: the page's own, so the session cookie and the XSRF token go with it.
  vi.stubGlobal('fetch', browserWindow.fetch.bind(browserWindow))
})
beforeEach(async () => {
  defineRoutes(server.routes)
  await visit(`${server.url}/precognition`)
  await mountApp()
  server.clear()
})
afterEach(unmountApp)
afterAll(async () => {
  vi.unstubAllGlobals()
  await server.close()
})

const field = () => document.querySelector('input[name="title"]') as unknown as HTMLInputElement
const text = (id: string) => document.querySelector(`[data-testid="${id}"]`)!.textContent

/** Types into the field and leaves it, as a user does: the form validates it on blur. */
async function typeAndLeave(value: string): Promise<void> {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field()), 'value')!.set!
    setter.call(field(), value)
    field().dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await act(async () => void field().dispatchEvent(new window.FocusEvent('focusout', { bubbles: true })))
}

test("useForm().validate() asks the server through the precognitive middleware: errors as they are typed, and the action never runs", async () => {
  await typeAndLeave('Hi')
  await waitFor(() => expect(text('error')).toBe('The title field must be at least 3 characters.'))
  await typeAndLeave('Hello')
  await waitFor(() => expect(text('valid')).toBe('valid'))
  expect(text('error')).toBe('')
  const posts = server.requests.filter((request) => request.method === 'POST')
  expect(posts.map((request) => [request.status, request.headers.precognition, request.headers['precognition-validate-only']])).toEqual([
    [422, 'true', 'title'],
    [204, 'true', 'title'],
  ])
})
