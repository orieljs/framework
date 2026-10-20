import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { chromium, type Browser, type Page } from '@playwright/test'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { startLiveServer, type LiveServer } from './server'

/**
 * o:navigate in a real browser, where scripts run: the new page's body scripts run, its new head scripts load first,
 * the scripts already on the page don't run again, and a `data-navigate-once` script runs once. A head script the
 * browser won't load doesn't hold the page back, and a later navigation wins over one still waiting. It needs the
 * Chromium that @playwright/test 1.63.0 uses (build 1243, never downloaded here). Without one it is skipped, unless
 * ORIEL_REQUIRE_BROWSER=1, when it fails.
 */
const browser: Browser | undefined = await chromium.launch().catch(() => undefined)

describe.skipIf(browser === undefined && process.env.ORIEL_REQUIRE_BROWSER !== '1')('o:navigate scripts in Chromium', () => {
  let server: LiveServer
  let page: Page

  beforeAll(async () => void (server = await startLiveServer()))
  afterAll(async () => {
    await browser?.close()
    await server?.close()
  })
  beforeEach(async () => {
    page = await browser!.newPage()
    await page.goto(`${server.url}/browser/scripts/one`)
    await page.waitForFunction(() => (window as unknown as { Live?: { first(): unknown } }).Live?.first() !== undefined)
  })
  afterEach(() => page.close())

  const ran = () => page.evaluate(() => (window as unknown as { ran: string[] }).ran)
  async function navigate(selector: string): Promise<void> {
    const done = page.evaluate(() => new Promise<void>((resolve) => window.addEventListener('live:navigated', () => resolve(), { once: true })))
    await page.click(selector)
    await done
  }

  test("the new page's head script loads first, then its body scripts run; data-navigate-once runs once", async () => {
    expect(await ran()).toEqual(['one', 'once'])
    await navigate('#to-two')
    expect(await page.textContent('#heading')).toBe('Scripts two')
    expect(await ran()).toEqual(['one', 'once', 'head', 'two:boolean'])
    await navigate('#to-one')
    expect(await ran()).toEqual(['one', 'once', 'head', 'two:boolean', 'one'])
    await navigate('#to-two')
    expect(await ran()).toEqual(['one', 'once', 'head', 'two:boolean', 'one', 'two:boolean'])
  })

  test("the page's Live components start after the swap, and the Live client is not loaded again", async () => {
    await navigate('#to-two')
    await page.click('#click')
    await page.evaluate(() => (window as unknown as { Live: { settled(): Promise<void> } }).Live.settled())
    expect(await page.textContent('#click')).toContain('Clicked 1')
    expect(await page.evaluate(() => document.querySelectorAll('script[type="module"]').length)).toBe(1)
    expect(await page.evaluate(() => document.querySelectorAll('script[src="/browser/scripts/head.js"]').length)).toBe(1)
  })

  test("a head script the browser never fetches (text/plain, nomodule) or can't load (a 404) doesn't hold the page back", async () => {
    await navigate('#to-three')
    expect(await page.textContent('#heading')).toBe('Scripts three')
    expect(await ran()).toEqual(['one', 'once', 'three'])
  })

  test('a second navigation while the first waits for a head script wins; the first never swaps its page in, nor pushes its URL', async () => {
    const entries = await page.evaluate(() => window.history.length)
    await page.click('#to-slow')
    await page.waitForFunction(() => document.querySelector('script[src="/browser/scripts/slow.js"]') !== null)
    // The old page stays live while it waits, at its own URL.
    expect(await page.evaluate(() => (window as unknown as { Live: { first(): unknown } }).Live.first() !== undefined)).toBe(true)
    expect(new URL(page.url()).pathname).toBe('/browser/scripts/one')
    await navigate('#to-two')
    expect(await page.textContent('#heading')).toBe('Scripts two')
    await page.waitForFunction(() => (window as unknown as { ran: string[] }).ran.includes('slow head'))
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(await page.textContent('#heading')).toBe('Scripts two')
    expect(new URL(page.url()).pathname).toBe('/browser/scripts/two')
    expect(await page.evaluate(() => window.history.length)).toBe(entries + 1)
    expect(await ran()).not.toContain('slow page')
    await page.click('#click')
    await page.evaluate(() => (window as unknown as { Live: { settled(): Promise<void> } }).Live.settled())
    expect(await page.textContent('#click')).toContain('Clicked 1')
  })

  test("a link that redirects to another origin loads that page in full: its scripts never run in this page's origin", async () => {
    const seen: string[] = []
    const foreign: Server = createServer((request, response) => {
      const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Accept, X-Oriel-Navigate' }
      const url = new URL(request.url ?? '/', 'http://localhost')
      if (request.method === 'OPTIONS') return void response.writeHead(204, cors).end()
      if (url.pathname === '/log') {
        seen.push(url.searchParams.get('in') ?? '')
        return void response.writeHead(204, cors).end()
      }
      const origin = `http://127.0.0.1:${(foreign.address() as AddressInfo).port}`
      const beacon = `new Image().src = '${origin}/log?in=' + encodeURIComponent(location.origin)`
      response.writeHead(200, { ...cors, 'Content-Type': 'text/html; charset=utf-8' })
      response.end(`<!doctype html><html><head><script>${beacon}</script></head><body><h1 id="heading">Foreign</h1></body></html>`)
    })
    await new Promise<void>((resolve) => foreign.listen(0, '127.0.0.1', resolve))
    const other = `http://127.0.0.1:${(foreign.address() as AddressInfo).port}`
    try {
      await page.evaluate((to) => document.querySelector('#to-out')!.setAttribute('href', `/browser/scripts/out?to=${encodeURIComponent(to)}`), `${other}/page`)
      await page.click('#to-out')
      await page.waitForURL(`${other}/page`)
      await page.waitForFunction(() => document.querySelector('#heading')?.textContent === 'Foreign')
      await expect.poll(() => seen).toContain(other)
      expect(seen).not.toContain(new URL(server.url).origin)
    } finally {
      await new Promise((resolve) => foreign.close(resolve))
    }
  })

  test("a page whose head names a new build of the client doesn't start a second one: an action runs once", async () => {
    await navigate('#to-deployed')
    expect(await page.textContent('#heading')).toBe('Scripts deployed')
    await page.waitForFunction(() => document.querySelectorAll('script[type="module"]').length === 2)
    server.clear()
    await page.click('#click')
    await page.evaluate(() => (window as unknown as { Live: { settled(): Promise<void> } }).Live.settled())
    expect(await page.textContent('#click')).toContain('Clicked 1')
    const calls = server.updates.flatMap((update) => update.components.flatMap((component) => component.calls.map((call) => call.method)))
    expect(calls).toEqual(['click'])
  })

  test('a tracked asset (data-navigate-track) whose URL changed makes o:navigate load the page in full; an unchanged one does not', async () => {
    await page.goto(`${server.url}/browser/scripts/tracked-one`)
    await page.waitForFunction(() => (window as unknown as { Live?: { first(): unknown } }).Live?.first() !== undefined)
    await page.evaluate(() => void ((window as unknown as { kept: boolean }).kept = true))
    await navigate('#to-tracked-again')
    expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBe(true)
    await page.click('#to-tracked-two')
    await page.waitForURL(`${server.url}/browser/scripts/tracked-two`)
    await page.waitForFunction(() => document.querySelector('#heading')?.textContent === 'Scripts tracked two')
    expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBeUndefined()
  })
})
