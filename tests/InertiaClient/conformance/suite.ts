// First: the browser globals must exist before @inertiajs/core loads.
import { browserWindow, document, visit } from './browser'
import { defineRoutes } from '@orieljs/inertia-client'
import type { HTMLElement, HTMLInputElement } from 'happy-dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { startConformanceServer, type ConformanceServer, type RecordedRequest } from './server'

/**
 * What an adapter provides to run the shared conformance suite. mount() starts the adapter's app on #app from the
 * page script in the current document, with the adapter's own versions of the fixture pages:
 *
 * - every page renders its root element with data-page="<component>";
 * - Conformance/Home: [data-testid=counter|stable|user|flash] show props.counter, props.stable,
 *   props.auth.user.name and page.flash.saved; Links [data-testid=link-other] → route('other'),
 *   [data-testid=reload-counter] → route('home') with only: ['counter'] and preserveState,
 *   [data-testid=link-deferred] → route('deferred'), [data-testid=put-item] → PUT route('items.update', { item: 1 })
 *   rendered as a button;
 * - Conformance/Other: [data-testid=title|user], Link [data-testid=link-home] → route('home');
 * - Conformance/Deferred: [data-testid=slow] shows props.slow, or 'loading' until it arrives;
 * - Conformance/Form: input[name=title] bound to useForm({ title: '' }), [data-testid=error-title] shows
 *   form.errors.title, [data-testid=processing] shows 'busy' while form.processing, [data-testid=submit] calls
 *   form.post(route('form.store')).
 */
export interface ConformanceAdapter {
  readonly name: string
  mount(): Promise<void>
  unmount(): Promise<void>
}

/** Polls until `check` passes (it throws until then), or fails after `timeout` ms. */
export async function waitFor(check: () => void, timeout = 3000): Promise<void> {
  const started = Date.now()
  for (;;) {
    try {
      check()
      return
    } catch (error) {
      if (Date.now() - started > timeout) throw error
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
  }
}

const byTestId = (id: string): HTMLElement | null => document.querySelector(`[data-testid="${id}"]`)
const textOf = (id: string): string | undefined => byTestId(id)?.textContent ?? undefined
const click = (id: string): void => {
  const element = byTestId(id)
  if (element === null) throw new Error(`No element with data-testid="${id}".`)
  element.click()
}

/** Registers the conformance suite for one adapter. */
export function runConformance(adapter: ConformanceAdapter): void {
  describe(`Inertia adapter conformance: ${adapter.name}`, () => {
    let server: ConformanceServer

    beforeAll(async () => {
      server = await startConformanceServer()
    })

    afterAll(async () => {
      await server.close()
    })

    beforeEach(() => {
      defineRoutes(server.routes)
      server.clear()
    })

    afterEach(async () => {
      await adapter.unmount()
    })

    const open = async (path: string) => {
      await visit(`${server.url}${path}`)
      await adapter.mount()
      server.clear()
    }
    const inertiaRequests = (): RecordedRequest[] => server.requests.filter((request) => request.headers['x-inertia'] === 'true')

    describe('visits', () => {
      test('the first visit renders the page from the page script', async () => {
        await open('/')
        expect(document.querySelector('[data-page="Conformance/Home"]')).not.toBeNull()
        expect(Number(textOf('counter'))).toBeGreaterThan(0)
      })

      test('a Link visit swaps the page, updates the URL and sends the Inertia headers', async () => {
        await open('/')
        click('link-other')
        await waitFor(() => expect(textOf('title')).toBe('Other page'))
        expect(browserWindow.location.pathname).toBe('/other')
        const [visit] = inertiaRequests()
        expect(visit).toMatchObject({ method: 'GET', path: '/other', status: 200 })
        expect(visit!.headers['x-requested-with']).toBe('XMLHttpRequest')
      })

      test('a PUT link gets a 303 and follows it with a GET', async () => {
        await open('/')
        click('put-item')
        await waitFor(() => expect(textOf('title')).toBe('Other page'))
        expect(inertiaRequests().map(({ method, path, status }) => [method, path, status])).toEqual([
          ['PUT', '/items/1', 303],
          ['GET', '/other', 200],
        ])
      })
    })

    describe('partial reloads', () => {
      test('only the requested props are fetched and replaced', async () => {
        await open('/')
        const counter = Number(textOf('counter'))
        click('reload-counter')
        await waitFor(() => expect(textOf('counter')).toBe(String(counter + 1)))
        expect(textOf('stable')).toBe(`stable-${counter}`)
        const [reload] = inertiaRequests()
        expect(reload!.headers['x-inertia-partial-component']).toBe('Conformance/Home')
        expect(reload!.headers['x-inertia-partial-data']).toBe('counter')
      })

      test('deferred props arrive in a follow-up request after the first render', async () => {
        await open('/deferred')
        expect(textOf('slow')).toBe('loading')
        await waitFor(() => expect(textOf('slow')).toBe('loaded'))
        expect(inertiaRequests()[0]!.headers['x-inertia-partial-data']).toBe('slow')
      })
    })

    describe('forms and errors', () => {
      const type = (value: string) => {
        const input = document.querySelector<HTMLInputElement>('input[name="title"]')!
        // The prototype's setter, like a user typing: React tracks values set through the element's own property.
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input) as object, 'value')!.set!.call(input, value)
        input.dispatchEvent(new browserWindow.Event('input', { bubbles: true }))
      }

      test('validation errors come back into the form, and the page keeps its state', async () => {
        await open('/form')
        type('ab')
        click('submit')
        await waitFor(() => expect(textOf('error-title')).toBe('The title field must be at least 3 characters.'))
        expect(document.querySelector<HTMLInputElement>('input[name="title"]')!.value).toBe('ab')
        expect(textOf('processing')).toBe('idle')
      })

      test('a valid submit posts with the CSRF token, redirects and shows the flash data', async () => {
        await open('/form')
        type('Hello')
        click('submit')
        await waitFor(() => expect(textOf('flash')).toBe('Hello'))
        const [post] = inertiaRequests()
        expect(post).toMatchObject({ method: 'POST', path: '/form', status: 302 })
        expect(post!.headers['x-xsrf-token']).toBeDefined()
      })
    })

    describe('shared data', () => {
      test('shared props are on every page', async () => {
        await open('/')
        expect(textOf('user')).toBe('Ann')
        click('link-other')
        await waitFor(() => expect(textOf('title')).toBe('Other page'))
        expect(textOf('user')).toBe('Ann')
      })
    })
  })
}
