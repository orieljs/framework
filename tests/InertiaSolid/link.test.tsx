// First: the browser globals must exist before @inertiajs/core loads.
import { browserWindow, document, visit } from '../InertiaClient/conformance/browser'
import { config } from '@inertiajs/core'
import { defineRoutes } from '@orieljs/inertia-client'
import { Link, router } from '@orieljs/inertia-solid'
import { createSignal } from 'solid-js'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { startConformanceServer, type ConformanceServer } from '../InertiaClient/conformance/server'
import { waitFor } from '../InertiaClient/conformance/suite'
import { mountApp } from './mount'

const mouseEvents: string[] = []
const visitEvents: string[] = []
const [linkClass, setLinkClass] = createSignal('tab')
const Home = () => (
  <main data-page="Conformance/Home">
    <Link data-testid="plain" class="nav" href="/other">Other</Link>
    <Link data-testid="classes" class={linkClass()} classList={{ active: linkClass() === 'tab' }} href="/other">Classes</Link>
    <Link data-testid="reactive-class" class={linkClass()} href="/other">Reactive</Link>
    <Link data-testid="post" href="/form" method="post">Post</Link>
    <Link data-testid="query" href="/other" data={{ page: 2 }}>Page 2</Link>
    <Link data-testid="options" href="/" only={['counter']} headers={{ 'X-Custom': 'yes' }} preserveState>Reload</Link>
    <Link data-testid="prefetch" href="/other" prefetch>Prefetch</Link>
    <Link data-testid="prefetch-home" href="/" prefetch preserveState>Prefetch home</Link>
    <Link
      data-testid="mouse"
      href="/other"
      onMouseEnter={() => mouseEvents.push('enter')}
      onMouseLeave={() => mouseEvents.push('leave')}
      onMouseDown={() => mouseEvents.push('down')}
    >
      Mouse
    </Link>
    <Link
      data-testid="confirm"
      href="/form"
      method="post"
      onBefore={() => {
        visitEvents.push('before')
        return false
      }}
    >
      Log out
    </Link>
    <Link
      data-testid="callbacks"
      href="/other"
      onBefore={() => void visitEvents.push('before')}
      onStart={() => visitEvents.push('start')}
      onSuccess={() => visitEvents.push('success')}
      onFinish={() => visitEvents.push('finish')}
    >
      Callbacks
    </Link>
    <Link data-testid="indices" href="/other" data={{ ids: [1, 2] }} queryStringArrayFormat="indices">Indices</Link>
    <Link data-testid="click-prefetch" href="/other" prefetch="click">Click prefetch</Link>
    <Link
      data-testid="tagged-prefetch"
      href="/other"
      prefetch
      cacheFor="1m"
      cacheTags={['posts']}
      onPrefetching={() => undefined}
      onPrefetched={() => undefined}
    >
      Tagged prefetch
    </Link>
    <Link
      data-testid="every-option"
      href="/other"
      preserveUrl
      async
      viewTransition
      queryStringArrayFormat="indices"
      cacheFor="1m"
      cacheTags={['posts']}
      onCancelToken={() => undefined}
      onBefore={() => undefined}
      onStart={() => undefined}
      onProgress={() => undefined}
      onFinish={() => undefined}
      onCancel={() => undefined}
      onSuccess={() => undefined}
      onError={() => undefined}
      onPrefetching={() => undefined}
      onPrefetched={() => undefined}
    >
      Every option
    </Link>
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

beforeEach(async () => {
  await visit(`${server.url}/`)
  unmount = await mountApp(pages)
  server.clear()
})

afterEach(() => {
  unmount?.()
  unmount = undefined
  mouseEvents.length = 0
  visitEvents.length = 0
})

const element = (testId: string) => document.querySelector(`[data-testid="${testId}"]`)!
const inertiaRequests = () => server.requests.filter((request) => request.headers['x-inertia'] === 'true')
const click = (testId: string) => element(testId).dispatchEvent(new browserWindow.MouseEvent('click', { bubbles: true, cancelable: true }))

test('renders an anchor with the attributes, a button for other methods, and GET data in the query string', () => {
  expect(element('plain').tagName).toBe('A')
  expect(element('plain').getAttribute('href')).toBe('/other')
  expect(element('plain').getAttribute('class')).toBe('nav')
  expect(element('post').tagName).toBe('BUTTON')
  expect(element('post').getAttribute('type')).toBe('button')
  expect(element('post').hasAttribute('href')).toBe(false)
  expect(element('query').getAttribute('href')).toBe('/other?page=2')
})

test('class follows its signal, and a classList still joins it', async () => {
  expect(element('reactive-class').getAttribute('class')).toBe('tab')
  expect(element('classes').className.split(' ').sort()).toEqual(['active', 'tab'])
  setLinkClass('tab current')
  await waitFor(() => expect(element('reactive-class').getAttribute('class')).toBe('tab current'))
  expect(element('classes').classList.contains('active')).toBe(false)
  expect(element('post').hasAttribute('class')).toBe(false)
  setLinkClass('tab')
})

test('a plain click visits through the router with the link options', async () => {
  element('options').dispatchEvent(new browserWindow.MouseEvent('click', { bubbles: true, cancelable: true }))
  await waitFor(() => expect(inertiaRequests()).toHaveLength(1))
  const [request] = inertiaRequests()
  expect(request!.headers['x-inertia-partial-data']).toBe('counter')
  expect(request!.headers['x-custom']).toBe('yes')
})

test('a modified click is left to the browser', async () => {
  const event = new browserWindow.MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })
  element('plain').dispatchEvent(event)
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(event.defaultPrevented).toBe(false)
  expect(inertiaRequests()).toHaveLength(0)
})

test('prefetch loads the page on hover, before any click', async () => {
  element('prefetch').dispatchEvent(new browserWindow.MouseEvent('mouseenter'))
  // Until the response is cached: unmounting cancels a prefetch still in flight (core then rejects a promise).
  await waitFor(() => expect(router.getCached('/other')).toBeTruthy())
  expect(inertiaRequests()).toHaveLength(1)
  expect(inertiaRequests()[0]).toMatchObject({ method: 'GET', path: '/other' })
  expect(inertiaRequests()[0]!.headers['purpose']).toBe('prefetch')
  expect(document.querySelector('[data-page="Conformance/Home"]')).not.toBeNull()
})

test("the caller's mouse handlers still fire when prefetch is off", async () => {
  element('mouse').dispatchEvent(new browserWindow.MouseEvent('mouseenter'))
  element('mouse').dispatchEvent(new browserWindow.MouseEvent('mousedown', { bubbles: true }))
  element('mouse').dispatchEvent(new browserWindow.MouseEvent('mouseleave'))
  expect(mouseEvents).toEqual(['enter', 'down', 'leave'])
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(inertiaRequests()).toHaveLength(0)
})

test('onBefore returning false cancels the visit before any request', async () => {
  click('confirm')
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(visitEvents).toEqual(['before'])
  expect(inertiaRequests()).toHaveLength(0)
})

test('the visit callbacks run on a visit', async () => {
  click('callbacks')
  // Sorted: core fires finish when the request ends, and success once the page is swapped in.
  await waitFor(() => expect([...visitEvents].sort()).toEqual(['before', 'finish', 'start', 'success']))
  expect(document.querySelector('[data-page="Conformance/Other"]')).not.toBeNull()
})

test('queryStringArrayFormat shapes the GET data in the href', () => {
  expect(decodeURIComponent(element('indices').getAttribute('href')!)).toBe('/other?ids[0]=1&ids[1]=2')
})

test('a click-only prefetch is not cached; cacheFor, cacheTags and the prefetch callbacks reach the router', async () => {
  const prefetch = vi.spyOn(router, 'prefetch').mockImplementation(() => undefined)
  try {
    element('click-prefetch').dispatchEvent(new browserWindow.MouseEvent('mousedown', { bubbles: true }))
    expect(prefetch).toHaveBeenCalledTimes(1)
    expect(prefetch.mock.calls[0]![2]).toEqual({ cacheFor: 0, cacheTags: [] })

    element('prefetch').dispatchEvent(new browserWindow.MouseEvent('mouseenter'))
    await waitFor(() => expect(prefetch).toHaveBeenCalledTimes(2))
    expect(prefetch.mock.calls[1]![2]).toEqual({ cacheFor: config.get('prefetch.cacheFor'), cacheTags: [] })

    element('tagged-prefetch').dispatchEvent(new browserWindow.MouseEvent('mouseenter'))
    await waitFor(() => expect(prefetch).toHaveBeenCalledTimes(3))
    const [url, options, cache] = prefetch.mock.calls[2]!
    expect(url).toBe('/other')
    expect(options).toMatchObject({ method: 'get', onPrefetching: expect.any(Function), onPrefetched: expect.any(Function) })
    expect(cache).toEqual({ cacheFor: '1m', cacheTags: ['posts'] })
  } finally {
    prefetch.mockRestore()
  }
})

test('the visit options and callbacks never reach the element as attributes', () => {
  expect(element('every-option').getAttributeNames().sort()).toEqual(['data-testid', 'href'])
})

test('a click within the hover delay cancels the pending prefetch', async () => {
  const prefetch = vi.spyOn(router, 'prefetch').mockImplementation(() => undefined)
  try {
    element('prefetch-home').dispatchEvent(new browserWindow.MouseEvent('mouseenter'))
    click('prefetch-home')
    // The page stays (preserveState), so only the click can stop the hover timer.
    await waitFor(() => expect(inertiaRequests()).toHaveLength(1))
    await new Promise((resolve) => setTimeout(resolve, config.get('prefetch.hoverDelay') + 50))
    expect(prefetch).not.toHaveBeenCalled()
  } finally {
    prefetch.mockRestore()
  }
})

test('hovering again restarts the hover delay instead of adding a prefetch', async () => {
  const prefetch = vi.spyOn(router, 'prefetch').mockImplementation(() => undefined)
  try {
    element('prefetch').dispatchEvent(new browserWindow.MouseEvent('mouseenter'))
    element('prefetch').dispatchEvent(new browserWindow.MouseEvent('mouseenter'))
    element('prefetch').dispatchEvent(new browserWindow.MouseEvent('mouseleave'))
    await new Promise((resolve) => setTimeout(resolve, config.get('prefetch.hoverDelay') + 50))
    expect(prefetch).not.toHaveBeenCalled()
  } finally {
    prefetch.mockRestore()
  }
})
