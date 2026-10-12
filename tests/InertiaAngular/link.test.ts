// First: the browser globals (window, document, events) must exist before @inertiajs/core loads.
import '../InertiaClient/conformance/browser'
import '@angular/compiler'
import { ChangeDetectionStrategy, Component, signal, type ApplicationRef } from '@angular/core'
import { router, type Page, type VisitOptions } from '@inertiajs/core'
import { Link } from '@orieljs/inertia-angular'
import { afterEach, beforeEach, expect, test, vi, type MockInstance } from 'vitest'
import { waitFor } from '../InertiaClient/conformance/suite'
import { renderComponent } from './helpers'

@Component({
  selector: 'test-links',
  imports: [Link],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a oLink id="plain" href="/posts">Posts</a>
    <a oLink id="bound" [href]="target()" [only]="['posts']" preserveState preserveScroll replace [headers]="{ 'X-Test': '1' }">Bound</a>
    <a oLink id="query" href="/search" [data]="{ q: 'oriel', page: 2 }">Search</a>
    <button oLink id="put" href="/items/1" method="put" [data]="{ done: true }">Done</button>
    <a oLink id="hover" href="/hover" prefetch>Hover</a>
    <a oLink id="mount" href="/mount" prefetch="mount" cacheFor="1m">Mount</a>
    <a
      oLink
      id="callbacks"
      href="/callbacks"
      [onBefore]="onBefore"
      [onStart]="onStart"
      [onProgress]="onProgress"
      [onSuccess]="onSuccess"
      [onError]="onError"
      [onFinish]="onFinish"
      [onCancel]="onCancel"
      [onCancelToken]="onCancelToken"
    >
      Callbacks
    </a>
    <a oLink id="options" href="/options" [data]="{ ids: [1, 2] }" preserveUrl async viewTransition queryStringArrayFormat="indices">Options</a>
    <a oLink id="scroll" href="/scroll" [preserveScroll]="keepScroll" preserveState="errors">Scroll</a>
    <a
      oLink
      id="tagged"
      href="/tagged"
      prefetch="mount"
      [cacheTags]="['posts', 'feed']"
      [onPrefetching]="onPrefetching"
      [onPrefetched]="onPrefetched"
      preserveUrl
      async
    >
      Tagged
    </a>
  `,
})
class Links {
  readonly target = signal('/first')
  readonly keepScroll = (page: Page) => page.component === 'Posts/Index'
  readonly onBefore = vi.fn<NonNullable<VisitOptions['onBefore']>>(() => false)
  readonly onStart = vi.fn()
  readonly onProgress = vi.fn()
  readonly onSuccess = vi.fn()
  readonly onError = vi.fn()
  readonly onFinish = vi.fn()
  readonly onCancel = vi.fn()
  readonly onCancelToken = vi.fn()
  readonly onPrefetching = vi.fn()
  readonly onPrefetched = vi.fn()
}

let app: ApplicationRef | undefined
let visit: MockInstance<typeof router.visit>
let prefetch: MockInstance<typeof router.prefetch>

beforeEach(() => {
  visit = vi.spyOn(router, 'visit').mockImplementation(() => undefined)
  prefetch = vi.spyOn(router, 'prefetch').mockImplementation(() => undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
  app?.destroy()
  app = undefined
  document.body.innerHTML = ''
})

async function render() {
  const rendered = await renderComponent(Links)
  app = rendered.app
  return rendered
}

const element = (id: string) => document.getElementById(id)!
const lastVisit = (): [string, VisitOptions] => visit.mock.calls.at(-1) as [string, VisitOptions]

test('a click on an anchor visits its href through the router instead of loading the page', async () => {
  await render()
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
  element('plain').dispatchEvent(event)
  expect(event.defaultPrevented).toBe(true)
  const [url, options] = lastVisit()
  expect(url).toBe('/posts')
  expect(options).toMatchObject({ method: 'get', preserveState: false, preserveScroll: false, replace: false, only: [], except: [] })
  expect(element('plain').getAttribute('href')).toBe('/posts')
})

test('modified clicks (new tab, new window) are left to the browser', async () => {
  await render()
  element('plain').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true }))
  expect(visit).not.toHaveBeenCalled()
})

test('bound inputs mirror LinkProps and follow their signals', async () => {
  const { ref } = await render()
  element('bound').click()
  expect(lastVisit()).toEqual([
    '/first',
    expect.objectContaining({ only: ['posts'], preserveState: true, preserveScroll: true, replace: true, headers: { 'X-Test': '1' } }),
  ])
  ref.instance.target.set('/second')
  await app!.whenStable()
  expect(element('bound').getAttribute('href')).toBe('/second')
  element('bound').click()
  expect(lastVisit()[0]).toBe('/second')
})

test("preserveScroll and preserveState take a function of the page or 'errors', as Inertia's Link does", async () => {
  const { ref } = await render()
  element('scroll').click()
  const [, options] = lastVisit()
  expect(options.preserveScroll).toBe(ref.instance.keepScroll)
  expect(options.preserveState).toBe('errors')
})

test('GET data goes into the query string', async () => {
  await render()
  expect(element('query').getAttribute('href')).toBe('/search?q=oriel&page=2')
  element('query').click()
  expect(lastVisit()[0]).toBe('/search?q=oriel&page=2')
})

test('a button link sends its method and data, preserves state by default and has no href', async () => {
  await render()
  expect(element('put').getAttribute('href')).toBeNull()
  expect(element('put').getAttribute('type')).toBe('button')
  element('put').click()
  expect(lastVisit()).toEqual(['/items/1', expect.objectContaining({ method: 'put', data: { done: true }, preserveState: true })])
})

test('data-loading is set while the visit runs', async () => {
  await render()
  element('plain').click()
  const options = lastVisit()[1]
  options.onStart!({} as never)
  await app!.whenStable()
  expect(element('plain').hasAttribute('data-loading')).toBe(true)
  options.onFinish!({} as never)
  await app!.whenStable()
  expect(element('plain').hasAttribute('data-loading')).toBe(false)
})

test('prefetch: on hover after the hover delay, and on mount with its cacheFor', async () => {
  await render()
  expect(prefetch).toHaveBeenCalledWith('/mount', expect.objectContaining({ method: 'get' }), { cacheFor: '1m', cacheTags: [] })
  element('hover').dispatchEvent(new MouseEvent('mouseenter'))
  await waitFor(() => expect(prefetch).toHaveBeenCalledWith('/hover', expect.objectContaining({ method: 'get' }), { cacheFor: expect.anything(), cacheTags: [] }))
})

test("the user's onBefore decides the visit: its return value reaches the router, so false cancels", async () => {
  const { ref } = await render()
  element('callbacks').click()
  const options = lastVisit()[1]
  expect(options.onBefore!({} as never)).toBe(false)
  expect(ref.instance.onBefore).toHaveBeenCalledTimes(1)
})

test('the user callbacks run after the directive bookkeeping and data-loading still toggles', async () => {
  const { ref } = await render()
  const links = ref.instance
  element('callbacks').click()
  const options = lastVisit()[1]
  const visitArgument = { id: 1 } as never
  options.onStart!(visitArgument)
  await app!.whenStable()
  expect(links.onStart).toHaveBeenCalledWith(visitArgument)
  expect(element('callbacks').hasAttribute('data-loading')).toBe(true)
  options.onProgress!({ percentage: 50 } as never)
  options.onSuccess!({} as never)
  options.onError!({} as never)
  options.onCancel!()
  const token = {} as never
  options.onCancelToken!(token)
  expect(links.onProgress).toHaveBeenCalledWith({ percentage: 50 })
  expect(links.onSuccess).toHaveBeenCalledTimes(1)
  expect(links.onError).toHaveBeenCalledTimes(1)
  expect(links.onCancel).toHaveBeenCalledTimes(1)
  expect(links.onCancelToken).toHaveBeenCalledWith(token)
  options.onFinish!(visitArgument)
  await app!.whenStable()
  expect(links.onFinish).toHaveBeenCalledWith(visitArgument)
  expect(element('callbacks').hasAttribute('data-loading')).toBe(false)
})

test('a link without user callbacks still toggles data-loading and does not throw', async () => {
  await render()
  element('plain').click()
  const options = lastVisit()[1]
  expect(() => {
    options.onStart!({} as never)
    options.onFinish!({} as never)
  }).not.toThrow()
})

test('preserveUrl, async, viewTransition and queryStringArrayFormat reach the visit', async () => {
  await render()
  expect(element('options').getAttribute('href')).toBe('/options?ids[0]=1&ids[1]=2')
  element('options').click()
  expect(lastVisit()[1]).toMatchObject({ preserveUrl: true, async: true, viewTransition: true, queryStringArrayFormat: 'indices' })
  element('plain').click()
  expect(lastVisit()[1]).toMatchObject({ preserveUrl: false, async: false, viewTransition: false })
})

test('cacheTags, the prefetch callbacks and the options reach router.prefetch', async () => {
  const { ref } = await render()
  const call = prefetch.mock.calls.find(([url]) => url === '/tagged')!
  expect(call[1]).toMatchObject({ method: 'get', preserveUrl: true, async: true })
  expect(call[1]!.onPrefetching).toBe(ref.instance.onPrefetching)
  expect(call[1]!.onPrefetched).toBe(ref.instance.onPrefetched)
  expect(call[2]).toEqual({ cacheFor: expect.anything(), cacheTags: ['posts', 'feed'] })
})
