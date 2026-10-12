import { chromium, type Browser, type Dialog, type Page } from '@playwright/test'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { startLiveServer, type LiveServer } from './server'

/**
 * The o:confirm story in a real browser: Chromium's own confirm and prompt dialogs, accepted and dismissed. It needs
 * the Chromium that @playwright/test 1.63.0 uses (build 1243, never downloaded here). Without one it is skipped, unless
 * ORIEL_REQUIRE_BROWSER=1, when it fails.
 */
const browser: Browser | undefined = await chromium.launch().catch(() => undefined)

describe.skipIf(browser === undefined && process.env.ORIEL_REQUIRE_BROWSER !== '1')('o:confirm in Chromium', () => {
  let server: LiveServer
  let page: Page
  const dialogs: string[] = []

  beforeAll(async () => void (server = await startLiveServer()))
  afterAll(async () => {
    await browser?.close()
    await server?.close()
  })
  beforeEach(async () => {
    dialogs.length = 0
    page = await browser!.newPage()
    await page.goto(`${server.url}/browser/confirm`)
    await page.waitForFunction(() => (window as unknown as { Live?: { first(): unknown } }).Live?.first() !== undefined)
    server.clear()
  })
  afterEach(() => page.close())

  /** Answers every dialog with the next answer: true accepts, false dismisses, a string is typed into a prompt. */
  function answer(...answers: Array<boolean | string>): void {
    page.on('dialog', (dialog: Dialog) => {
      dialogs.push(`${dialog.type()}: ${dialog.message()}`)
      const next = answers.shift() ?? false
      void (next === false ? dialog.dismiss() : dialog.accept(typeof next === 'string' ? next : undefined))
    })
  }

  const settled = () => page.evaluate(() => (window as unknown as { Live: { settled(): Promise<void> } }).Live.settled())
  const log = () => page.textContent('#log')

  test('an accepted confirm dialog runs the action', async () => {
    answer(true)
    await page.click('#tag')
    await settled()
    expect(dialogs).toEqual(['confirm: Delete this tag?'])
    expect(server.updates).toHaveLength(1)
    expect(await log()).toBe('tag')
  })

  test('a dismissed confirm dialog runs nothing, not even the action of the row around the button', async () => {
    answer(false, false)
    await page.click('#tag')
    await page.click('#inner')
    await settled()
    expect(dialogs).toEqual(['confirm: Delete this tag?', 'confirm: Remove the row?'])
    expect(server.updates).toHaveLength(0)
    expect(await log()).toBe('')
  })

  test('the default question and a line break', async () => {
    answer(true, true)
    await page.click('#default')
    await settled()
    await page.click('#lines')
    await settled()
    expect(dialogs).toEqual(['confirm: Are you sure?', 'confirm: Delete the post?\nIts comments go too.'])
    expect(await log()).toBe('default,lines')
  })

  test('a prompt runs the action only for the exact answer, and not when dismissed', async () => {
    answer('delete', false, 'DELETE')
    for (let i = 0; i < 3; i++) {
      await page.click('#typed')
      await settled()
    }
    expect(dialogs).toEqual(['prompt: Type DELETE to confirm', 'prompt: Type DELETE to confirm', 'prompt: Type DELETE to confirm'])
    expect(server.updates).toHaveLength(1)
    expect(await log()).toBe('typed')
  })

  test('a dismissed form is neither sent nor submitted by the browser; an accepted one is sent', async () => {
    answer(false, true)
    await page.click('#send')
    await settled()
    expect(page.url()).toBe(`${server.url}/browser/confirm`)
    expect(server.updates).toHaveLength(0)
    await page.click('#send')
    await settled()
    expect(dialogs).toEqual(['confirm: Send it?', 'confirm: Send it?'])
    expect(await log()).toBe('form')
    expect(page.url()).toBe(`${server.url}/browser/confirm`)
  })
})
