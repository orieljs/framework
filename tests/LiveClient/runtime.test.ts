import { browserWindow, visit } from '../InertiaClient/conformance/browser'
import { Live, type Component } from '@orieljs/live-client'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { morph } from '../../src/Oriel/LiveClient/morph'
import { startLiveServer, type LiveServer } from './server'

let server: LiveServer
beforeAll(async () => void (server = await startLiveServer()))
afterAll(() => server.close())
beforeEach(() => server?.clear())
afterEach(() => Live.stop())

const $ = (selector: string) => document.querySelector(selector) as HTMLElement
const text = (selector: string) => $(selector).textContent

async function open(path: string): Promise<void> {
  await visit(server.url + path)
  Live.start()
}

async function click(selector: string): Promise<void> {
  $(selector).click()
  await Live.settled()
}

describe('start', () => {
  test('finds the components on the page and sets window.Live', async () => {
    await open('/counter')
    expect(Live.all().map((component) => component.name)).toEqual(['counter'])
    expect((window as unknown as { Live: unknown }).Live).toBe(Live)
    expect(Live.first()!.get('count')).toBe(0)
  })
})

describe('actions', () => {
  test('o:click calls the method and morphs the new HTML in', async () => {
    await open('/counter')
    const button = $('#inc')
    await click('#inc')
    expect(text('#count')).toBe('1')
    expect($('#inc')).toBe(button)
    await click('#inc5')
    expect(text('#count')).toBe('6')
    expect(Live.first()!.get('count')).toBe(6)
  })

  test('requests carry X-Oriel-Live and the XSRF token from the cookie, and pass CSRF', async () => {
    await open('/counter')
    await click('#inc')
    const [request] = server.updates
    expect(request!.headers['x-oriel-live']).toBe('true')
    expect(request!.headers['x-xsrf-token']).toBeTruthy()
    expect(request!.components[0]!.calls).toEqual([{ method: 'increment', params: [] }])
  })

  test('calls made in the same tick go out in one request', async () => {
    await open('/counter')
    $('#inc').click()
    $('#inc5').click()
    await Live.settled()
    expect(server.updates).toHaveLength(1)
    expect(server.updates[0]!.components[0]!.calls.map((call) => call.method)).toEqual(['increment', 'increment'])
    expect(text('#count')).toBe('6')
  })

  test('a set() made while a request is in flight survives its response; the component queues the next request', async () => {
    await open('/form')
    const form = Live.first()!
    void form.set('name', 'Annabel')
    const first = form.commit()
    await Promise.resolve()
    expect(form.inFlight).toBe(true)
    void form.set('email', 'a@b.c')
    const saved = form.call('save')
    // The state right after the first response is applied, before the queued request goes out.
    const afterFirst = first.then(() => ({ email: form.get('email'), input: ($('#email') as HTMLInputElement).value }))
    await Live.settled()
    await expect(afterFirst).resolves.toEqual({ email: 'a@b.c', input: 'a@b.c' })
    await expect(saved).resolves.toBeNull()
    expect(server.updates.map((request) => request.components[0]!.updates)).toEqual([{ name: 'Annabel' }, { email: 'a@b.c' }])
    expect(server.updates.map((request) => request.components[0]!.calls.map((call) => call.method))).toEqual([['$refresh'], ['save']])
    // Sent after the first answer: it carries the snapshot that answer returned.
    expect(JSON.parse(server.updates[1]!.components[0]!.snapshot).data).toMatchObject({ name: 'Annabel', email: '' })
    expect(form.get('email')).toBe('a@b.c')
    expect(($('#email') as HTMLInputElement).value).toBe('a@b.c')
    expect(text('#saved')).toBe('Annabel')
  })

  test('component.call() resolves with the return value; magic $set works from a directive', async () => {
    await open('/counter')
    expect(await Live.first()!.call('increment', [3])).toBe(3)
    await click('#toggle')
    expect(text('#count')).toBe('100')
  })

  test('key modifiers: o:keydown-enter only fires on Enter', async () => {
    await open('/counter')
    $('#key').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'a', bubbles: true }))
    $('#key').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await Live.settled()
    expect(text('#count')).toBe('10')
  })

  test('o:key keeps keyed elements when a list is reordered', async () => {
    await open('/counter')
    const first = $('li')
    await click('#reverse')
    expect([...document.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['c', 'b', 'a'])
    expect(document.querySelectorAll('li')[2]).toBe(first)
  })

  test('nested components are keyed by o:id: a parent re-render that drops one keeps the others', () => {
    document.body.innerHTML =
      '<div o:id="parent"><section o:id="first"><b>first child</b></section><section o:id="second"><b>second child</b></section></div>'
    const parent = { el: $('[o\\:id="parent"]') } as unknown as Component
    const second = $('[o\\:id="second"]')
    // What the server sends when the first child is gone: the remaining child as an o:id placeholder.
    morph(parent, '<div o:id="parent"><section o:id="second"></section></div>')
    expect(document.querySelector('[o\\:id="first"]')).toBeNull()
    expect(document.querySelectorAll('section')).toHaveLength(1)
    expect($('[o\\:id="second"]')).toBe(second)
    expect(second.innerHTML).toBe('<b>second child</b>')
  })
})

describe('failures', () => {
  test("an app's own 423 doesn't reload the page; only password.confirm's does", async () => {
    window.sessionStorage.clear()
    await open('/counter')
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => undefined)
    const failed = vi.fn()
    window.addEventListener('live:request-failed', failed)
    vi.spyOn(window, 'fetch')
      .mockResolvedValueOnce(new Response('{"message":"The record is locked."}', { status: 423, headers: { 'Content-Type': 'application/json' } }) as never)
      .mockResolvedValueOnce(new Response('<h1>Locked</h1>', { status: 423, headers: { 'Content-Type': 'text/html' } }) as never)
    await click('#inc')
    await click('#inc')
    expect(reload).not.toHaveBeenCalled()
    expect(failed.mock.calls.map(([event]) => (event as CustomEvent).detail)).toEqual([{ status: 423 }, { status: 423 }])
    expect(window.sessionStorage.getItem('oriel:live:401-reload')).toBeNull()
    expect(text('#count')).toBe('0')
    window.removeEventListener('live:request-failed', failed)
    vi.restoreAllMocks()
  })

  test('a 419 asks to reload the page', async () => {
    await open('/counter')
    const confirm = vi.fn(() => false)
    const original = window.confirm
    window.confirm = confirm
    browserWindow.document.cookie = 'XSRF-TOKEN=invalid; path=/'
    const failed = vi.fn()
    window.addEventListener('live:request-failed', failed)
    await click('#inc')
    expect(confirm).toHaveBeenCalledWith('This page has expired.\nWould you like to refresh the page?')
    expect((failed.mock.calls[0]![0] as CustomEvent).detail).toEqual({ status: 419 })
    expect(text('#count')).toBe('0')
    window.confirm = original
    window.removeEventListener('live:request-failed', failed)
  })

  test('a 401 (signed out in another tab) reloads the page, so its auth middleware sends the browser to log in', async () => {
    await open('/counter')
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => undefined)
    vi.spyOn(window, 'fetch').mockResolvedValueOnce(new Response('{"message":"Unauthenticated."}', { status: 401 }) as never)
    const failed = vi.fn()
    window.addEventListener('live:request-failed', failed)
    await click('#inc')
    expect(reload).toHaveBeenCalledOnce()
    expect((failed.mock.calls[0]![0] as CustomEvent).detail).toEqual({ status: 401 })
    expect(text('#count')).toBe('0')
    window.removeEventListener('live:request-failed', failed)
    vi.restoreAllMocks()
  })

  test('a 423 (the password confirmation ran out) reloads the page once, as a 401 does', async () => {
    window.sessionStorage.clear()
    await open('/counter')
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => undefined)
    vi.spyOn(window, 'fetch').mockResolvedValueOnce(new Response('{"message":"Password confirmation required."}', { status: 423 }) as never)
    await click('#inc')
    expect(reload).toHaveBeenCalledOnce()
    expect(text('#count')).toBe('0')
    vi.restoreAllMocks()
  })

  test('a poll answered 401 reloads the page once, then stops instead of reloading in a loop', async () => {
    window.sessionStorage.clear()
    await open('/poll')
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => undefined)
    const fetch = vi.spyOn(window, 'fetch').mockImplementation(async () => new Response('{"message":"Unauthenticated."}', { status: 401 }) as never)
    // The first 401 reloads; the page that loads again (a public page) polls into another 401, which must not reload.
    await vi.waitFor(() => expect(fetch.mock.calls.length).toBeGreaterThanOrEqual(2), { timeout: 2000 })
    await Live.settled()
    const calls = fetch.mock.calls.length
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(reload).toHaveBeenCalledOnce()
    expect(fetch.mock.calls.length).toBe(calls)
    vi.restoreAllMocks()
    window.sessionStorage.clear()
  })

  test('a poll slower than ten seconds still reloads only once', async () => {
    window.sessionStorage.setItem('oriel:live:401-reload', String(Date.now() - 15_000))
    await open('/poll')
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => undefined)
    const fetch = vi.spyOn(window, 'fetch').mockImplementation(async () => new Response('{"message":"Unauthenticated."}', { status: 401 }) as never)
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled(), { timeout: 2000 })
    await Live.settled()
    expect(reload).not.toHaveBeenCalled()
    vi.restoreAllMocks()
    window.sessionStorage.clear()
  })

  test('a Live response that succeeds forgets an earlier 401 reload', async () => {
    window.sessionStorage.setItem('oriel:live:401-reload', String(Date.now()))
    await open('/counter')
    await click('#inc')
    expect(window.sessionStorage.getItem('oriel:live:401-reload')).toBeNull()
  })

  test("a redirect from the page route's middleware is followed", async () => {
    await open('/counter')
    const href = vi.spyOn(window.location, 'href', 'set').mockImplementation(() => undefined)
    vi.spyOn(window, 'fetch').mockResolvedValueOnce({ ok: true, status: 200, redirected: true, url: `${server.url}/dashboard` } as never)
    await click('#inc')
    expect(href).toHaveBeenCalledWith(`${server.url}/dashboard`)
    expect(text('#count')).toBe('0')
    vi.restoreAllMocks()
  })

  test('updates carried by a failed request go out again with the next one; values set since then win', async () => {
    await open('/form')
    const form = Live.first()!
    const original = window.confirm
    window.confirm = vi.fn(() => false)
    const token = /(?:^|;\s*)XSRF-TOKEN=([^;]*)/.exec(browserWindow.document.cookie)![1]!
    browserWindow.document.cookie = 'XSRF-TOKEN=invalid; path=/'
    void form.set('name', 'An')
    void form.set('email', 'a@b.c')
    const failed = form.commit()
    await Promise.resolve()
    expect(form.inFlight).toBe(true)
    void form.set('name', 'Annabel')
    await expect(failed).rejects.toThrow('Live request failed with status 419.')
    browserWindow.document.cookie = `XSRF-TOKEN=${token}; path=/`
    await form.commit()
    expect(server.updates.map((request) => request.components[0]!.updates)).toEqual([
      { name: 'An', email: 'a@b.c' },
      { name: 'Annabel', email: 'a@b.c' },
    ])
    expect(JSON.parse(text('#state')!)).toMatchObject({ name: 'Annabel', email: 'a@b.c' })
    window.confirm = original
  })

  test('a rejected call rejects component.call()', async () => {
    await open('/counter')
    await expect(Live.first()!.call('render')).rejects.toThrow('Live request failed with status 403.')
  })

  test('a validation error partway through a commit still settles every call in it', async () => {
    await open('/form')
    const form = Live.first()!
    void form.set('name', 'An')
    const calls = [form.call('save'), form.call('save')]
    await expect(Promise.all(calls)).resolves.toEqual([undefined, undefined])
    expect(server.updates).toHaveLength(1)
    expect(server.updates[0]!.components[0]!.calls.map((call) => call.method)).toEqual(['save', 'save'])
    expect(text('#error')).toBe('The name field must be at least 3 characters.')
    expect(text('#saved')).toBe('')
  })
})
