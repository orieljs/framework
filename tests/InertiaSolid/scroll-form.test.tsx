// First: the browser globals must exist before @inertiajs/core loads.
import { browserWindow, document, visit } from '../InertiaClient/conformance/browser'
import { defineRoutes } from '@orieljs/inertia-client'
import { Form, InfiniteScroll, usePage, type FormSlot, type InfiniteScrollRef } from '@orieljs/inertia-solid'
import { For } from 'solid-js'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { startConformanceServer, type ConformanceServer } from '../InertiaClient/conformance/server'
import { waitFor } from '../InertiaClient/conformance/suite'
import { mountApp } from './mount'

/** happy-dom's IntersectionObserver never fires: these are triggered by the test. */
class FakeIntersectionObserver {
  static all: FakeIntersectionObserver[] = []
  targets: Element[] = []
  constructor(readonly callback: (entries: Array<{ isIntersecting: boolean; target: Element }>, observer: unknown) => void) {
    FakeIntersectionObserver.all.push(this)
  }
  observe(target: Element) {
    this.targets.push(target)
  }
  unobserve(target: Element) {
    this.targets = this.targets.filter((candidate) => candidate !== target)
  }
  disconnect() {
    this.targets = []
  }
  takeRecords() {
    return []
  }
  /** Tells every observer of `element` that it is in view. */
  static show(element: unknown) {
    for (const observer of FakeIntersectionObserver.all) {
      if (observer.targets.includes(element as Element)) observer.callback([{ isIntersecting: true, target: element as Element }], observer)
    }
  }
}
// Core's InfiniteScroll reads the global one; Oriel's components read window's.
Object.assign(browserWindow, { IntersectionObserver: FakeIntersectionObserver })
Object.assign(globalThis, { IntersectionObserver: FakeIntersectionObserver })

const handles: { scroll?: InfiniteScrollRef; form?: FormSlot } = {}

const Scroll = (props: { items: { data: Array<{ id: number }> } }) => (
  <main data-page="Conformance/Scroll">
    <InfiniteScroll
      data="items"
      class="list"
      ref={(scroll) => (handles.scroll = scroll)}
      next={(slot) => <span data-testid="next">{slot.loading ? 'loading' : slot.hasMore ? 'more' : 'end'}</span>}
    >
      <For each={props.items.data}>{(item) => <p data-testid="item">{item.id}</p>}</For>
    </InfiniteScroll>
  </main>
)

const Manual = (props: { items: { data: Array<{ id: number }> } }) => (
  <main data-page="Conformance/Scroll">
    <InfiniteScroll data="items" manual next={(slot) => (slot.hasMore ? <button data-testid="load-more" onClick={() => slot.fetch()}>Load more</button> : null)}>
      <For each={props.items.data}>{(item) => <p data-testid="item">{item.id}</p>}</For>
    </InfiniteScroll>
  </main>
)

const FormPage = () => {
  const page = usePage()
  return (
    <main data-page="Conformance/Form">
      <Form action="/form" method="post" class="form" ref={(form) => (handles.form = form)} resetOnError={['title']}>
        {(form) => (
          <>
            <input name="title" value="" />
            <input name="tags[]" value="a" />
            <span data-testid="error">{form.errors.title ?? ''}</span>
            <span data-testid="processing">{form.processing ? 'busy' : 'idle'}</span>
            <span data-testid="dirty">{form.isDirty ? 'dirty' : 'clean'}</span>
            <span data-testid="flash">{String((page.flash as Record<string, unknown>).saved ?? '')}</span>
            <button data-testid="submit" type="submit">
              Save
            </button>
          </>
        )}
      </Form>
    </main>
  )
}
const Home = () => <main data-page="Conformance/Home" />

let server: ConformanceServer
let unmount: (() => void) | undefined

beforeAll(async () => {
  server = await startConformanceServer()
  defineRoutes(server.routes)
})
afterAll(() => server.close())
beforeEach(() => void (FakeIntersectionObserver.all = []))
afterEach(() => {
  unmount?.()
  unmount = undefined
})

const text = (testId: string) => document.querySelector(`[data-testid="${testId}"]`)?.textContent
const items = () => Array.from(document.querySelectorAll('[data-testid="item"]'), (item) => Number(item.textContent))

async function open(path: string, scroll: typeof Scroll = Scroll) {
  await visit(`${server.url}${path}`)
  unmount = await mountApp({ 'Conformance/Scroll': scroll, 'Conformance/Form': FormPage, 'Conformance/Home': Home })
  server.clear()
}

describe('InfiniteScroll', () => {
  test('loads the next page when its end comes into view, merging the items, until there are no more', async () => {
    await open('/scroll')
    expect(items()).toEqual([1, 2, 3, 4, 5])
    expect(document.querySelector('.list')?.tagName).toBe('DIV')
    expect(text('next')).toBe('more')
    const end = document.querySelector('[data-testid="next"]')!.parentElement!
    FakeIntersectionObserver.show(end)
    await waitFor(() => expect(items()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]))
    expect(server.requests.at(-1)!.headers['x-inertia-partial-data']).toBe('items')
    handles.scroll!.fetchNext()
    await waitFor(() => expect(items()).toHaveLength(15))
    expect(text('next')).toBe('end')
    expect(handles.scroll!.hasNext()).toBe(false)
  })

  test('manual: a next slot loads the next page when asked', async () => {
    await open('/scroll', Manual)
    ;(document.querySelector('[data-testid="load-more"]') as unknown as HTMLElement).click()
    await waitFor(() => expect(items()).toHaveLength(10))
  })
})

describe('Form', () => {
  // Core's resetFormFields() reads a whole form with the global FormData: the page's, as in a browser.
  beforeAll(() => void vi.stubGlobal('FormData', browserWindow.FormData))
  afterAll(() => void vi.unstubAllGlobals())

  test('submits the form fields to its action; errors and processing show; resetOnError empties the field', async () => {
    await open('/form')
    const title = document.querySelector('input[name="title"]') as unknown as HTMLInputElement
    title.value = 'Hi'
    title.dispatchEvent(new window.Event('input', { bubbles: true }))
    await waitFor(() => expect(text('dirty')).toBe('dirty'))
    ;(document.querySelector('[data-testid="submit"]') as unknown as HTMLElement).click()
    await waitFor(() => expect(text('error')).toBe('The title field must be at least 3 characters.'))
    expect(text('processing')).toBe('idle')
    expect(title.value).toBe('')
    const post = server.requests.find((request) => request.method === 'POST')!
    expect([post.path, post.headers['x-inertia']]).toEqual(['/form', 'true'])
  })

  test('a valid submit follows the redirect; reset() and defaults() work on the fields', async () => {
    await open('/form')
    const title = document.querySelector('input[name="title"]') as unknown as HTMLInputElement
    title.value = 'Hello'
    handles.form!.submit()
    await waitFor(() => expect(document.querySelector('main[data-page="Conformance/Home"]')).not.toBeNull())
    expect(server.requests.filter((request) => request.method === 'POST')).toHaveLength(1)
  })

  test('getData() reads the fields; reset() puts them back; defaults() makes the current values the new defaults', async () => {
    await open('/form')
    const title = document.querySelector('input[name="title"]') as unknown as HTMLInputElement
    title.value = 'Draft'
    expect(handles.form!.getData()).toEqual({ title: 'Draft', tags: ['a'] })
    handles.form!.reset('title')
    expect(title.value).toBe('')
    title.value = 'Kept'
    handles.form!.defaults()
    title.value = 'Changed'
    handles.form!.reset()
    expect(title.value).toBe('Kept')
  })
})
