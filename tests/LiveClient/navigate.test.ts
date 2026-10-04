import { browserWindow, visit } from '../InertiaClient/conformance/browser'
import { Live } from '@orieljs/live-client'
import Alpine from 'alpinejs'
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { startLiveServer, type LiveServer } from './server'

let server: LiveServer
beforeAll(async () => void (server = await startLiveServer()))
afterAll(() => server.close())
afterEach(() => Live.stop())

const $ = (selector: string) => document.querySelector(selector) as HTMLElement
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function open(path: string): Promise<void> {
  await visit(server.url + path)
  Live.start()
}

function navigated(): Promise<void> {
  return new Promise((resolve) => window.addEventListener('live:navigated', () => resolve(), { once: true }))
}

describe('o:navigate', () => {
  test('a click fetches the page, swaps the body, merges the head and pushes the URL', async () => {
    await open('/one')
    const done = navigated()
    $('#to-two').dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }))
    await done
    expect(window.location.pathname).toBe('/two')
    expect(document.title).toBe('Two')
    expect(document.head.querySelectorAll('meta[name="page"]')).toHaveLength(1)
    expect(document.querySelector('meta[name="page"]')!.getAttribute('content')).toBe('Two')
    expect($('#heading').textContent).toBe('Page two')
    expect(Live.all().map((component) => component.name)).toEqual(['page-two'])
    $('#visit').click()
    await Live.settled()
    expect($('#visits').textContent).toBe('1')
  })

  test('back (popstate on a Live history entry) loads the previous page without pushing', async () => {
    await open('/one')
    let done = navigated()
    $('#to-two').click()
    await done
    expect(window.history.state).toEqual({ live: true })
    // What the browser does on back: the URL changes, then popstate fires with that entry's state.
    done = navigated()
    browserWindow.happyDOM.setURL(server.url + '/one')
    window.dispatchEvent(new window.PopStateEvent('popstate', { state: { live: true } }))
    await done
    expect(window.location.pathname).toBe('/one')
    expect($('#heading').textContent).toBe('Page one')
  })

  test('mousedown prefetches; the click uses the prefetched page', async () => {
    await open('/one')
    const fetch = vi.spyOn(browserWindow, 'fetch')
    $('#to-two').dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }))
    const done = navigated()
    $('#to-two').click()
    await done
    expect(fetch.mock.calls.filter(([url]) => String(url).endsWith('/two'))).toHaveLength(1)
    fetch.mockRestore()
  })

  test('a failed prefetch falls back to a full page load and the link works again afterwards', async () => {
    await open('/one')
    const fetch = vi.spyOn(browserWindow, 'fetch').mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')))
    $('#to-two').dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }))
    $('#to-two').click()
    await sleep(20)
    expect($('#heading').textContent).toBe('Page one')
    // The full page load: happy-dom (main frame navigation disabled here) only sets the URL.
    expect(window.location.pathname).toBe('/two')
    fetch.mockRestore()
    browserWindow.happyDOM.setURL(server.url + '/one')
    $('#to-two').dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }))
    const done = navigated()
    $('#to-two').click()
    await done
    expect($('#heading').textContent).toBe('Page two')
    expect(window.location.pathname).toBe('/two')
  })

  test('a failed prefetch that is never clicked is dropped quietly', async () => {
    await open('/one')
    const fetch = vi.spyOn(browserWindow, 'fetch').mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')))
    $('#to-two').dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true, button: 0 }))
    await sleep(20)
    fetch.mockRestore()
    const done = navigated()
    $('#to-two').click()
    await done
    expect($('#heading').textContent).toBe('Page two')
  })

  test('modified clicks are left to the browser', async () => {
    await open('/one')
    const event = new window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, metaKey: true })
    $('#to-two').dispatchEvent(event)
    await sleep(20)
    expect(event.defaultPrevented).toBe(false)
    expect($('#heading').textContent).toBe('Page one')
  })

  test('redirect(url, { navigate: true }) navigates without a full page load', async () => {
    await open('/one')
    const done = navigated()
    $('#go').click()
    await done
    expect(window.location.pathname).toBe('/two')
    expect($('#heading').textContent).toBe('Page two')
  })
})

describe('events', () => {
  test('dispatch() reaches every listening component, in one request', async () => {
    await open('/events')
    $('#ping').click()
    await Live.settled()
    await Live.settled()
    expect([...document.querySelectorAll('.received')].map((el) => el.textContent)).toEqual(['sender', 'sender'])
  })

  test('Live.dispatch() and Live.on() from scripts; dispatchTo() targets a component name', async () => {
    await open('/events')
    const seen = vi.fn()
    const off = Live.on('pinged', seen)
    Live.dispatch('pinged', { by: 'script' })
    await Live.settled()
    expect(seen).toHaveBeenCalledWith({ by: 'script' })
    off()
    Live.dispatchTo('receiver', 'pinged', { by: 'direct' })
    await Live.settled()
    expect([...document.querySelectorAll('.received')].map((el) => el.textContent)).toEqual(['script,direct', 'script,direct'])
    expect(Live.getByName('receiver')).toHaveLength(2)
  })
})

describe('Alpine', () => {
  test('Alpine state survives a morph (Alpine.cloneNode) without Live bundling Alpine', async () => {
    await visit(server.url + '/toggle')
    ;(window as unknown as { Alpine: typeof Alpine }).Alpine = Alpine
    Alpine.start()
    Live.start()
    $('#open').click()
    await sleep(10)
    expect($('#panel').style.display).toBe('')
    $('#inc').click()
    await Live.settled()
    expect($('#count').textContent).toBe('1')
    expect($('#panel').style.display).toBe('')
    expect($('#alpine').getAttribute('x-data')).toBe('{ open: false }')
  })
})
