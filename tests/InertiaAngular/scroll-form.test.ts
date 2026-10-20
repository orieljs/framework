// First: the browser globals must exist before @inertiajs/core loads.
import { browserWindow, document, visit } from '../InertiaClient/conformance/browser'
// Angular's own packages ship partial declarations: @angular/compiler links them at runtime under Vitest.
import '@angular/compiler'
import { ChangeDetectionStrategy, Component, input, viewChild, type ApplicationRef } from '@angular/core'
import { defineRoutes } from '@orieljs/inertia-client'
import { createInertiaApp, Form, InfiniteScroll, InfiniteScrollNext, router, type PageComponent } from '@orieljs/inertia-angular'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { startConformanceServer, type ConformanceServer } from '../InertiaClient/conformance/server'
import { waitFor } from '../InertiaClient/conformance/suite'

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
// Core's InfiniteScroll reads the global one; Oriel's directives read window's.
Object.assign(browserWindow, { IntersectionObserver: FakeIntersectionObserver })
Object.assign(globalThis, { IntersectionObserver: FakeIntersectionObserver })

const handles: { scroll?: InfiniteScroll; form?: Form } = {}

@Component({
  selector: 'scroll-page',
  imports: [InfiniteScroll, InfiniteScrollNext],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main data-page="Conformance/Scroll">
      <o-infinite-scroll data="items" [manual]="manual" class="list">
        @for (item of items().data; track item.id) {
          <p data-testid="item">{{ item.id }}</p>
        }
        <ng-template oInfiniteScrollNext let-next>
          @if (manual) {
            @if (next.hasMore) {
              <button data-testid="load-more" (click)="next.fetch()">Load more</button>
            }
          } @else {
            <span data-testid="next">{{ next.loading ? 'loading' : next.hasMore ? 'more' : 'end' }}</span>
          }
        </ng-template>
      </o-infinite-scroll>
    </main>
  `,
})
class ScrollPage {
  static manual = false
  readonly manual = ScrollPage.manual
  readonly items = input.required<{ data: Array<{ id: number }> }>()
  readonly scroll = viewChild.required(InfiniteScroll)
  constructor() {
    queueMicrotask(() => (handles.scroll = this.scroll()))
  }
}

@Component({
  selector: 'form-page',
  imports: [Form],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main data-page="Conformance/Form">
      <form oForm action="/form" method="post" class="form" [resetOnError]="['title']" #form="oForm">
        <input name="title" value="" />
        <input name="tags[]" value="a" />
        <span data-testid="error">{{ form.errors['title'] ?? '' }}</span>
        <span data-testid="processing">{{ form.processing ? 'busy' : 'idle' }}</span>
        <span data-testid="dirty">{{ form.isDirty ? 'dirty' : 'clean' }}</span>
        <button data-testid="submit" type="submit">Save</button>
      </form>
    </main>
  `,
})
class FormPage {
  readonly form = viewChild.required(Form)
  constructor() {
    queueMicrotask(() => (handles.form = this.form()))
  }
}

@Component({ selector: 'home-page', changeDetection: ChangeDetectionStrategy.OnPush, template: `<main data-page="Conformance/Home"></main>` })
class HomePage {}

const pages: Record<string, PageComponent> = { 'Conformance/Scroll': ScrollPage, 'Conformance/Form': FormPage, 'Conformance/Home': HomePage }

let server: ConformanceServer
let app: ApplicationRef | undefined

beforeAll(async () => {
  server = await startConformanceServer()
  defineRoutes(server.routes)
})
afterAll(() => server.close())
beforeEach(() => {
  FakeIntersectionObserver.all = []
  ScrollPage.manual = false
})
afterEach(() => {
  router.cancelAll()
  app?.destroy()
  app = undefined
})

const text = (testId: string) => document.querySelector(`[data-testid="${testId}"]`)?.textContent?.trim()
const items = () => Array.from(document.querySelectorAll('[data-testid="item"]'), (item) => Number(item.textContent))

async function open(path: string): Promise<void> {
  await visit(`${server.url}${path}`)
  const ready = new Promise<void>((resolve) => {
    const off = router.on('navigate', () => {
      off()
      resolve()
    })
  })
  app = await createInertiaApp({ resolve: (name) => pages[name]!, progress: false })
  await ready
  await app.whenStable()
  server.clear()
}

describe('InfiniteScroll', () => {
  test('loads the next page when its end comes into view, merging the items, until there are no more', async () => {
    await open('/scroll')
    expect(items()).toEqual([1, 2, 3, 4, 5])
    expect(document.querySelector('o-infinite-scroll')?.getAttribute('class')).toBe('list')
    expect(text('next')).toBe('more')
    FakeIntersectionObserver.show(document.querySelector('[data-testid="next"]')!.parentElement)
    await waitFor(() => expect(items()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]))
    expect(server.requests.at(-1)!.headers['x-inertia-partial-data']).toBe('items')
    handles.scroll!.fetchNext()
    await waitFor(() => expect(items()).toHaveLength(15))
    await waitFor(() => expect(text('next')).toBe('end'))
    expect(handles.scroll!.hasNext()).toBe(false)
  })

  test('manual: the next template loads the next page when asked', async () => {
    ScrollPage.manual = true
    await open('/scroll')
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
    expect(document.querySelector('form')!.getAttribute('action')).toBe('/form')
  })

  test('a valid submit follows the redirect', async () => {
    await open('/form')
    ;(document.querySelector('input[name="title"]') as unknown as HTMLInputElement).value = 'Hello'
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
