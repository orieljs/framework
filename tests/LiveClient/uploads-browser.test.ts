import { chromium, type Browser, type Page } from '@playwright/test'
import { rmSync } from 'node:fs'
import { FakeFile } from '@orieljs/framework/testing'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { UPLOAD_ROOT } from './app/config/filesystems'
import { startLiveServer, type LiveServer } from './server'

/**
 * Uploads in a real browser: a picked file goes up with its progress and shows its preview (the image loads through
 * the signed link), and the re-render keeps the input's file. It needs the Chromium that @playwright/test 1.63.0 uses
 * (build 1243, never downloaded here). Without one it is skipped, unless ORIEL_REQUIRE_BROWSER=1, when it fails.
 */
const browser: Browser | undefined = await chromium.launch().catch(() => undefined)

describe.skipIf(browser === undefined && process.env.ORIEL_REQUIRE_BROWSER !== '1')('Live uploads in Chromium', () => {
  let server: LiveServer
  let page: Page

  beforeAll(async () => void (server = await startLiveServer()))
  afterAll(async () => {
    await browser?.close()
    await server?.close()
    rmSync(UPLOAD_ROOT, { recursive: true, force: true })
  })
  beforeEach(async () => void (page = await browser!.newPage()))
  afterEach(() => page.close())

  const started = () => page.waitForFunction(() => (window as unknown as { Live?: { first(): unknown } }).Live?.first() !== undefined)
  const settled = () => page.evaluate(() => (window as unknown as { Live: { settled(): Promise<void> } }).Live.settled())
  const png = async (name: string) => ({ name, mimeType: 'image/png', buffer: Buffer.from(await FakeFile.image(name, 30, 20).arrayBuffer()) })

  test('a picked file uploads with its progress, its preview loads, and saving stores it and empties the input', async () => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(`${server.url}/browser/uploads`)
    await started()
    await page.evaluate(() => {
      const log: string[] = []
      ;(window as unknown as { uploadLog: string[] }).uploadLog = log
      for (const type of ['live-upload-start', 'live-upload-progress', 'live-upload-finish', 'live-upload-error']) {
        document.addEventListener(type, (event) => log.push(type === 'live-upload-progress' ? `progress:${(event as CustomEvent<{ progress: number }>).detail.progress}` : type))
      }
    })
    await page.setInputFiles('#photo', await png('me.png'))
    await page.waitForSelector('#preview')
    await settled()
    const log = await page.evaluate(() => (window as unknown as { uploadLog: string[] }).uploadLog)
    expect(log[0]).toBe('live-upload-start')
    expect(log).toContain('progress:100')
    expect(log.at(-1)).toBe('live-upload-finish')
    await page.waitForFunction(() => (document.querySelector('#preview') as HTMLImageElement).naturalWidth === 30)
    // The re-render changed the input's class and kept its file.
    expect(await page.getAttribute('#photo', 'class')).toBe('file chosen')
    expect(await page.inputValue('#photo')).toBe('C:\\fakepath\\me.png')
    expect(await page.isHidden('#photo-loading')).toBe(true)
    await page.click('#save')
    await settled()
    expect(await page.textContent('#saved')).toMatch(/^photos\/[A-Za-z0-9]{40}\.png$/)
    expect(await page.inputValue('#photo')).toBe('')
    expect(errors).toEqual([])
  })

  test('a file over the upload rules shows its error, and picking another one replaces it', async () => {
    await page.goto(`${server.url}/browser/uploads`)
    await started()
    await page.setInputFiles('#photo', { name: 'big.png', mimeType: 'image/png', buffer: Buffer.alloc(101 * 1024) })
    await page.waitForSelector('#error')
    expect(await page.textContent('#error')).toBe('The photo field must not be greater than 100 kilobytes.')
    await page.setInputFiles('#photo', await png('small.png'))
    await page.waitForSelector('#preview')
    expect(await page.$('#error')).toBeNull()
  })
})
