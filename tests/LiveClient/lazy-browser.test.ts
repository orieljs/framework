import { chromium, type Browser, type Page } from '@playwright/test'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { startLiveServer, type LiveServer } from './server'

/**
 * Lazy components in a real browser, with its IntersectionObserver: one below the fold loads when it is scrolled to.
 * It needs the Chromium that @playwright/test 1.63.0 uses (build 1243, never downloaded here). Without one it is
 * skipped, unless ORIEL_REQUIRE_BROWSER=1, when it fails.
 */
const browser: Browser | undefined = await chromium.launch().catch(() => undefined)

describe.skipIf(browser === undefined && process.env.ORIEL_REQUIRE_BROWSER !== '1')('lazy Live components in Chromium', () => {
  let server: LiveServer
  let page: Page

  beforeAll(async () => void (server = await startLiveServer()))
  afterAll(async () => {
    await browser?.close()
    await server?.close()
  })
  beforeEach(async () => void (page = await browser!.newPage()))
  afterEach(() => page.close())

  const started = () => page.waitForFunction(() => (window as unknown as { Live?: { first(): unknown } }).Live?.first() !== undefined)
  const settled = () => page.evaluate(() => (window as unknown as { Live: { settled(): Promise<void> } }).Live.settled())

  test('a lazy component loads when it is scrolled into view; one with lazy="on-load" loads with the page', async () => {
    await page.goto(`${server.url}/browser/lazy`)
    await started()
    await page.waitForFunction(() => document.querySelector('#report-b')?.textContent === 'Report b ready')
    await settled()
    expect(await page.textContent('#report-a')).toBe('Loading…')
    await page.locator('#report-a').scrollIntoViewIfNeeded()
    await page.waitForFunction(() => document.querySelector('#report-a')?.textContent === 'Report a ready')
  })
})
