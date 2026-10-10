import { Route, session } from '@orieljs/framework'
import type { HttpRequest, Next } from '@orieljs/framework/contracts'
import { Live } from '@orieljs/live'
import { beforeEach, describe, expect, test } from 'vitest'
import { Leave, Notice } from './support/notice'
import { LiveTest, postUpdate, snapshotOf } from './support/LiveTest'

const t = LiveTest.boot()

/** A web middleware that flashes before the route action runs (here, before the Live update). */
class Welcome {
  static active = false
  async handle(request: HttpRequest, next: Next) {
    if (Welcome.active) session().flash('status', 'Welcome back.')
    return next(request)
  }
}

beforeEach(() => {
  Welcome.active = false
  Route.pushMiddlewareToGroup('web', Welcome)
  // In the web group, as the app's routes/web.ts: the session ages its flash data at the end of each request.
  Route.middleware('web').group(() => {
    Route.get('/notice', Notice)
    Route.get('/leave', Leave)
  })
})

async function page(uri: string) {
  const response = await t.get(uri)
  response.assertOk()
  return { snapshot: snapshotOf(response.content), html: response.content }
}

/** The status the page shows on a fresh request. */
async function status(): Promise<string> {
  const { html } = await page('/notice')
  return / id="status"[^>]*>([^<]*)<\/p>/.exec(html)![1]!
}

function htmlOf(response: { json(): unknown }, index = 0): string {
  return (response.json() as { components: Array<{ effects: { html: string } }> }).components[index]!.effects.html
}

describe('a flash set during a Live update', () => {
  test('shows in that response only: the next request no longer has it', async () => {
    const { snapshot } = await page('/notice')
    const response = await postUpdate(t, { snapshot, calls: [{ method: 'save' }] })
    expect(htmlOf(response)).toContain('Saved.')
    expect(await status()).toBe('none')
  })

  test('and is gone for the next update too', async () => {
    const { snapshot } = await page('/notice')
    await postUpdate(t, { snapshot, calls: [{ method: 'save' }] })
    expect(htmlOf(await postUpdate(t, { snapshot, calls: [{ method: '$refresh' }] }))).toContain('none')
  })

  test('stays for the next page when the update redirects (flash, then redirect)', async () => {
    const { snapshot } = await page('/notice')
    const response = await postUpdate(t, { snapshot, calls: [{ method: 'saveAndLeave' }] })
    expect((response.json() as { components: Array<{ effects: { redirect?: string } }> }).components[0]!.effects.redirect).toBe('/notice')
    expect(await status()).toBe('Saved.')
    expect(await status()).toBe('none')
  })

  test('stays when another component of the same request redirects', async () => {
    const notice = (await page('/notice')).snapshot
    const leave = (await page('/leave')).snapshot
    await postUpdate(t, { snapshot: notice, calls: [{ method: 'save' }] }, { snapshot: leave, calls: [{ method: 'go' }] })
    expect(await status()).toBe('Saved.')
  })

  test('leaves keys flashed before the update alone (a web middleware flashed them)', async () => {
    const { snapshot } = await page('/notice')
    Welcome.active = true
    expect(htmlOf(await postUpdate(t, { snapshot, calls: [{ method: '$refresh' }] }))).toContain('Welcome back.')
    Welcome.active = false
    expect(await status()).toBe('Welcome back.')
    expect(await status()).toBe('none')
  })

  test('a key flashed last request and again in the update shows in the update only', async () => {
    const { snapshot } = await page('/notice')
    await postUpdate(t, { snapshot, calls: [{ method: 'saveAndLeave' }] })
    const next = await page('/notice')
    expect(next.html).toContain('Saved.')
    expect(htmlOf(await postUpdate(t, { snapshot: next.snapshot, calls: [{ method: 'save' }] }))).toContain('Saved.')
    expect(await status()).toBe('none')
  })

  test('Live.test(): a flash from call() renders, and the next request no longer has it', async () => {
    const notice = await Live.test(Notice)
    await notice.call('save')
    notice.assertSee('Saved.')
    expect(await status()).toBe('none')
  })

  test('Live.test(): a flash before a redirect is still there for the next request', async () => {
    const notice = await Live.test(Notice)
    await notice.call('saveAndLeave')
    notice.assertRedirect('/notice')
    expect(await status()).toBe('Saved.')
  })
})
