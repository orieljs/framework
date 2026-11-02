import { chromium, type Browser } from '@playwright/test'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { startLiveServer, type LiveServer } from './server'

/**
 * Live on a page cached without a session (as at a CDN): its components get a session, and their CSRF token, with one
 * request before their first update. It needs the Chromium that @playwright/test 1.63.0 uses (build 1243, never
 * downloaded here). Without one it is skipped, unless ORIEL_REQUIRE_BROWSER=1, when it fails.
 */
const browser: Browser | undefined = await chromium.launch().catch(() => undefined)

describe.skipIf(browser === undefined && process.env.ORIEL_REQUIRE_BROWSER !== '1')('Live on a cached page in Chromium', () => {
  let server: LiveServer

  beforeAll(async () => void (server = await startLiveServer({ enforceCsrf: true })))
  afterAll(async () => {
    await browser?.close()
    await server?.close()
  })

  test('on a cached page, the lazy component loads and the counter counts, after one session request', async () => {
    const context = await browser!.newContext()
    const page = await context.newPage()
    const sessions: string[] = []
    const expired: string[] = []
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === '/oriel/live/session') sessions.push(request.method())
    })
    page.on('response', (response) => {
      if (response.status() === 419) expired.push(new URL(response.url()).pathname)
    })
    page.on('dialog', (dialog) => void dialog.dismiss())

    await page.goto(`${server.url}/browser/cached`)
    await page.waitForFunction(() => /^\S{20,}$/.test(document.querySelector('#token')?.getAttribute('data-token') ?? ''), undefined, { timeout: 5000 })
    await page.click('#inc')
    await page.click('#inc')
    await page.waitForFunction(() => document.querySelector('#count')?.textContent === '2', undefined, { timeout: 5000 })

    expect(sessions).toEqual(['GET'])
    expect(expired).toEqual([])
    expect((await context.cookies()).some((cookie) => cookie.name === 'XSRF-TOKEN')).toBe(true)
    await context.close()
  }, 20_000)
})
