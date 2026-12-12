import { app, Route, vite } from '@orieljs/framework'
import type { HttpRequest, HttpResponse, Middleware, Next } from '@orieljs/framework/contracts'
import { RefreshDatabase } from '@orieljs/framework/testing'
import { expect, test } from 'vitest'
import { User } from '../../app/Models/User'
import { TestCase } from '../TestCase'

const t = TestCase.boot({ uses: [RefreshDatabase] })

test('the home page shows the welcome view, self-contained', async () => {
  const response = await t.get('/')
  response.assertOk().assertViewIs('welcome').assertSee('Oriel').assertSee('Documentation').assertSee('Release notes')
  const html = String(response.getContent())
  expect(html).toContain('<meta name="viewport"')
  expect(html).not.toMatch(/@import|fonts\.googleapis|<link rel="stylesheet"|<script/)
})

test('it says what the app runs on: the Oriel version, the runtime and the environment', async () => {
  const runtime = process.versions.bun === undefined ? `Node ${process.versions.node}` : `Bun ${process.versions.bun}`
  ;(await t.get('/')).assertSee(`Your app is running · Oriel ${app().version} · ${runtime} · testing`)
})

/** The custom properties the first `selector { … }` rule of the page's stylesheet sets, sorted. */
function variables(html: string, selector: string): string[] {
  const start = html.indexOf(`${selector} {`)
  expect(start, selector).toBeGreaterThan(-1)
  const rule = html.slice(start, html.indexOf('}', start))
  return [...rule.matchAll(/(--[\w-]+):/g)].map((match) => match[1]!).sort()
}

test('without an appearance cookie it follows the system: one stylesheet for light and dark', async () => {
  const html = String((await t.get('/')).getContent())
  expect(html).toContain('<html lang="en">')
  expect(html).toContain(':root { color-scheme: light dark;')
  expect(html).toContain(':root.light { color-scheme: light; }')
  expect(html).toContain(':root.dark { color-scheme: dark;')
  expect(html).toContain('@media (prefers-color-scheme: dark) { :root:not(.light) {')
})

test('its colours need no light-dark(): the Dark class and a dark system set every colour the light theme sets', async () => {
  const html = String((await t.get('/')).getContent())
  expect(html).not.toContain('light-dark(')
  const light = variables(html, ':root').filter((name) => name !== '--sans' && name !== '--mono')
  expect(light.length).toBeGreaterThan(20)
  expect(variables(html, ':root.dark')).toEqual(light)
  expect(variables(html, ':root:not(.light)')).toEqual(light)
  // The values too: the light palette in :root, the dark one under the Dark class and on a dark system.
  expect(html).toContain(':root { color-scheme: light dark; --ink: #16131f;')
  expect(html).toContain(':root.dark { color-scheme: dark; --ink: #fff;')
  expect(html).toContain(':root:not(.light) { --ink: #fff;')
})

/** What an app's Content-Security-Policy middleware does first: a nonce for this request (Laravel's useCspNonce()). */
class UseCspNonce implements Middleware {
  async handle(request: HttpRequest, next: Next): Promise<HttpResponse> {
    vite().useCspNonce('test-nonce')
    return next(request)
  }
}

test('its inline styles carry the CSP nonce when the app sets one, and no nonce attribute otherwise', async () => {
  expect(String((await t.get('/')).getContent())).toContain('<style>')
  Route.pushMiddlewareToGroup('web', UseCspNonce)
  expect(String((await t.get('/')).getContent())).toContain('<style nonce="test-nonce">')
})

test('without a login route there are no Log in or Register links', async ({ skip }) => {
  const html = String((await t.get('/')).getContent())
  // The starter kits name a login route themselves: the tests below cover their links.
  if (Route.has('login')) skip()
  expect(html).not.toContain('>Log in<')
  expect(html).not.toContain('>Register<')
  expect(html).not.toContain('aria-label="Account"')
})

test('with login and register routes, guests get Log in and Register links', async () => {
  Route.get('/login', () => 'login').name('login')
  Route.get('/register', () => 'register').name('register')
  ;(await t.get('/')).assertOk().assertSee('<a class="pill ghost" href="/login">Log in</a>', false).assertSee('<a class="pill primary" href="/register">Register</a>', false)
})

test('a signed-in user gets a Dashboard link instead', async () => {
  Route.get('/login', () => 'login').name('login')
  const user = await User.factory().create()
  const html = String((await t.actingAs(user).get('/')).assertOk().getContent())
  expect(html).toContain('<a class="pill primary" href="/dashboard">Dashboard</a>')
  expect(html).not.toContain('>Log in<')
})
