import { join } from 'node:path'
import { chromium, type Browser, type Page } from '@playwright/test'
import { Application, AuthManager, serve, type RunningServer } from '@orieljs/framework'
import { ConfigRepository } from '@orieljs/framework/contracts'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { HandleInertiaRequests } from './app/app/Http/Middleware/HandleInertiaRequests'
import { fixtureUsers } from './app/app/Support/user'

/**
 * Live inside an Inertia app (docs/live.md's "Live in an Inertia app"): the Inertia middleware in `web`, a Live page in
 * its own layout beside a Route.inertia() page, one session. In Chromium, where o:navigate's full load can be seen;
 * skipped without the browser @playwright/test uses, unless ORIEL_REQUIRE_BROWSER=1, when it fails.
 */
const browser: Browser | undefined = await chromium.launch().catch(() => undefined)

describe.skipIf(browser === undefined && process.env.ORIEL_REQUIRE_BROWSER !== '1')('Live in an Inertia app', () => {
  let app: Application
  let server: RunningServer
  let page: Page

  beforeAll(async () => {
    app = await Application.configure({ basePath: join(import.meta.dirname, 'app') })
      .withRouting({ web: 'routes/inertia.ts' })
      .withMiddleware((middleware) => void middleware.web({ append: [HandleInertiaRequests] }))
      .create()
    app.make(AuthManager).provider('fixture', () => fixtureUsers)
    app.make(ConfigRepository).set('auth.providers.users', { driver: 'fixture' })
    server = await serve(app, { port: 0, hostname: '127.0.0.1', signals: false, publicPath: false, onListen: () => undefined })
  })
  afterAll(async () => {
    await browser?.close()
    await server?.close()
    await app?.terminate()
  })
  beforeEach(async () => {
    HandleInertiaRequests.seen = []
    page = await browser!.newPage()
  })
  afterEach(() => page.close())

  async function openLive(path: string): Promise<void> {
    await page.goto(server.url + path)
    await page.waitForFunction(() => (window as unknown as { Live?: { first(): unknown } }).Live?.first() !== undefined)
  }

  const inertiaPage = () => page.evaluate(() => JSON.parse(document.querySelector('script[data-page]')?.textContent ?? 'null') as { component: string; props: Record<string, unknown> } | null)

  test('a Live page in an Inertia app renders in its own layout and updates through the Inertia middleware', async () => {
    await openLive('/who')
    expect(await page.title()).toBe('Who am I')
    expect(await inertiaPage()).toBeNull()
    expect(await page.evaluate(() => (window as unknown as { inertiaLoaded?: boolean }).inertiaLoaded)).toBeUndefined()

    await page.click('#increment')
    await page.evaluate(() => (window as unknown as { Live: { settled(): Promise<void> } }).Live.settled())
    expect(await page.textContent('#increment')).toBe('1')
    // The update went through the web group's Inertia middleware, as the page did.
    expect(HandleInertiaRequests.seen).toEqual(expect.arrayContaining(['who', 'oriel/live/update']))
  })

  test('the signed-in user is the same on both pages; shared props reach only the Inertia page', async () => {
    await page.goto(`${server.url}/sign-in`)
    await page.waitForURL(`${server.url}/who`)
    expect(await page.textContent('#who')).toBe('Ann Example')
    expect(await page.content()).not.toContain('only-in-inertia-props')

    await page.goto(`${server.url}/home`)
    const home = await inertiaPage()
    expect(home?.component).toBe('Home')
    expect(home?.props.auth).toEqual({ user: { name: 'Ann Example' } })
    expect(home?.props.sharedOnly).toBe('only-in-inertia-props')
  })

  test('o:navigate from a Live page to an Inertia page loads it in full', async () => {
    await openLive('/who')
    await page.evaluate(() => void ((window as unknown as { kept: boolean }).kept = true))

    await page.click('#to-home')
    await page.waitForURL(`${server.url}/home`)
    await page.waitForFunction(() => (window as unknown as { inertiaLoaded?: boolean }).inertiaLoaded === true)

    expect((await inertiaPage())?.component).toBe('Home')
    expect(await page.evaluate(() => (window as unknown as { kept?: boolean }).kept)).toBeUndefined()
  })
})
