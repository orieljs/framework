import { runInNewContext } from 'node:vm'
import { Route, vite } from '@orieljs/framework'
import type { HttpRequest, HttpResponse, Middleware, Next } from '@orieljs/framework/contracts'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import { appearance, HandleAppearance } from '../../app/Http/Middleware/HandleAppearance'
import { TestCase } from '../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

/** The <html> tag and the inline script of a page, for a given `appearance` cookie (none: no cookie). */
async function page(cookie?: string): Promise<{ html: string; script: string | undefined }> {
  if (cookie !== undefined) t.withUnencryptedCookie('appearance', cookie)
  const content = String((await t.get('/login')).assertOk().getContent())
  return { html: /<html[^>]*>/.exec(content)![0], script: /<script>([^<]*)<\/script>/.exec(content)?.[1] }
}

/** Runs a page's inline script against a browser whose system setting is dark or light; returns <html>'s classes. */
function run(script: string, systemIsDark: boolean): string[] {
  const classes = new Set<string>()
  runInNewContext(script, {
    window: { matchMedia: (query: string) => ({ matches: systemIsDark && query === '(prefers-color-scheme: dark)' }) },
    document: { documentElement: { classList: { add: (name: string) => classes.add(name) } } },
  })
  return [...classes]
}

test('the cookie reads as light, dark or system, and anything else as system', () => {
  expect(HandleAppearance.parse('light')).toBe('light')
  expect(HandleAppearance.parse('dark')).toBe('dark')
  expect(HandleAppearance.parse('system')).toBe('system')
  expect(HandleAppearance.parse(undefined)).toBe('system')
  expect(HandleAppearance.parse('DARK')).toBe('system')
  expect(HandleAppearance.parse('dark;')).toBe('system')
})

test('Dark is set on <html> by the server, with no script', async () => {
  const { html, script } = await page('dark')
  expect(html).toBe('<html class="dark" lang="en">')
  expect(script).toBeUndefined()
})

test('Light has no class and no script', async () => {
  const { html, script } = await page('light')
  expect(html).toBe('<html lang="en">')
  expect(script).toBeUndefined()
})

test('System, no cookie or an unknown value: the inline script follows the system setting', async () => {
  // No cookie first: the test client keeps sending a cookie once it has been given one.
  for (const cookie of [undefined, 'system', 'sepia']) {
    const { html, script } = await page(cookie)
    expect(html, String(cookie)).toBe('<html lang="en">')
    expect(script, String(cookie)).toBeDefined()
    expect(run(script!, true), String(cookie)).toEqual(['dark'])
    expect(run(script!, false), String(cookie)).toEqual([])
  }
})

test('the script comes first in <head>, before the icon and the stylesheet, so the first paint has the class', async () => {
  const content = String((await t.get('/login')).getContent())
  const script = content.indexOf('<script>')
  expect(script).toBeGreaterThan(-1)
  expect(script).toBeLessThan(content.indexOf('<link rel="icon"'))
})

/** What an app's Content-Security-Policy middleware does first: a nonce for this request (Laravel's useCspNonce()). */
class UseCspNonce implements Middleware {
  async handle(request: HttpRequest, next: Next): Promise<HttpResponse> {
    vite().useCspNonce('test-nonce')
    return next(request)
  }
}

test('with a CSP nonce the System script carries it, so a nonce-based policy lets it run', async () => {
  Route.pushMiddlewareToGroup('web', UseCspNonce)
  const content = String((await t.get('/login')).assertOk().getContent())
  expect(content).toMatch(/<script nonce="test-nonce">if\(window\.matchMedia/)
})

test('each request keeps its own appearance, even when they overlap', async () => {
  Route.middleware('web').get('/appearance-probe', async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
    return appearance()
  })
  const [dark, light] = await Promise.all([
    t.get('/appearance-probe', { Cookie: 'appearance=dark' }),
    t.get('/appearance-probe', { Cookie: 'appearance=light' }),
  ])
  expect(dark.getContent()).toBe('dark')
  expect(light.getContent()).toBe('light')
})

test('outside the web middleware the appearance is system', async () => {
  Route.get('/appearance-probe', () => appearance())
  ;(await t.withUnencryptedCookie('appearance', 'dark').get('/appearance-probe')).assertOk().assertContent('system')
})

test('the welcome page takes Light or Dark from the cookie and otherwise follows the system', async () => {
  const tag = async (cookie: string) => /<html[^>]*>/.exec(String((await t.withUnencryptedCookie('appearance', cookie).get('/')).getContent()))![0]
  expect(await tag('dark')).toBe('<html class="dark" lang="en">')
  expect(await tag('light')).toBe('<html class="light" lang="en">')
  expect(await tag('system')).toBe('<html lang="en">')
})
