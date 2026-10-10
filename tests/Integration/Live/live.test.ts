// First: the browser globals must exist before the Live client loads.
import { visit } from '../../InertiaClient/conformance/browser'
import { join } from 'node:path'
import { Application, AuthManager, LiveServiceProvider, serve, type RunningServer } from '@orieljs/framework'
import { ConfigRepository } from '@orieljs/framework/contracts'
import { Live } from '@orieljs/live-client'
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest'

let app: Application
let server: RunningServer

beforeAll(async () => {
  // The default providers only: LiveServiceProvider comes from defaultProviders().
  app = await Application.configure({ basePath: join(import.meta.dirname, 'app') })
    .withRouting({ web: 'routes/web.ts' })
    .create()
  // No users table: every visitor is a guest, which the /archive gate allows until the test closes it.
  app.make(AuthManager).provider('none', () => ({
    retrieveById: async () => undefined,
    retrieveByToken: async () => undefined,
    updateRememberToken: async () => undefined,
    retrieveByCredentials: async () => undefined,
    validateCredentials: async () => false,
  }))
  app.make(ConfigRepository).set('auth.providers.users', { driver: 'none' })
  server = await serve(app, { port: 0, hostname: '127.0.0.1', signals: false, publicPath: false, onListen: () => undefined })
})
afterAll(async () => {
  await server.close()
  await app.terminate()
})
afterEach(() => {
  Live.stop()
  app.make(ConfigRepository).set('archive.open', true)
})

const $ = <E extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<E>(selector)!
const navigated = () => new Promise<void>((resolve) => window.addEventListener('live:navigated', () => resolve(), { once: true }))

async function open(path: string): Promise<void> {
  await visit(server.url + path)
  Live.start()
}

function type(selector: string, value: string): void {
  $<HTMLInputElement>(selector).value = value
  $(selector).dispatchEvent(new window.Event('input', { bubbles: true }))
}

test('Live is a default provider and app/Live components are registered by name', () => {
  expect(app.getProviders().map((provider) => provider.constructor)).toContain(LiveServiceProvider)
})

test('a full-page component renders in its layout and updates on click', async () => {
  await open('/counter')
  expect(document.title).toBe('Counter')
  expect(Live.all().map((component) => component.name)).toEqual(['counter'])
  $('#increment').click()
  await Live.settled()
  expect($('#count').textContent).toBe('1')
})

test('embedded components: o:model, validation errors and an event from one component to another', async () => {
  await open('/dashboard')
  expect(Live.all().map((component) => component.name)).toEqual(['posts.create-post', 'post-count'])

  type('#title', 'ab')
  $('#save').click()
  await Live.settled()
  expect($('#error').textContent).toBe('The title field must be at least 3 characters.')
  expect($<HTMLInputElement>('#title').value).toBe('ab')
  expect($('#posts').textContent).toBe('No posts')

  type('#title', 'Hello')
  $('#save').click()
  await Live.settled()
  expect(document.querySelector('#error')).toBeNull()
  expect($<HTMLInputElement>('#title').value).toBe('')
  expect($('#posts').textContent).toBe('Hello')
})

test('o:navigate swaps the page and the new page\'s components work', async () => {
  await open('/counter')
  const done = navigated()
  $('#to-dashboard').click()
  await done
  expect(window.location.pathname).toBe('/dashboard')
  expect(document.title).toBe('Dashboard')
  expect($('#heading').textContent).toBe('Dashboard')
  type('#title', 'Again')
  $('#save').click()
  await Live.settled()
  expect($('#posts').textContent).toBe('Again')
})

const entries = () => [...document.querySelectorAll('#entries li')].map((item) => item.textContent)
const currentPage = () => document.querySelector('nav[aria-label="Pagination"] [aria-current="page"]')?.textContent
const pageButton = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('nav[aria-label="Pagination"] button')].find((button) => button.textContent === label)!

test('WithPagination: the <Pagination> buttons page through, and the address bar stays', async () => {
  await open('/archive')
  expect(entries()).toEqual(['Entry 1', 'Entry 2', 'Entry 3', 'Entry 4', 'Entry 5'])
  expect([currentPage(), pageButton('« Previous').disabled]).toEqual(['1', true])
  pageButton('Next »').click()
  await Live.settled()
  expect(entries()).toEqual(['Entry 6', 'Entry 7', 'Entry 8', 'Entry 9', 'Entry 10'])
  expect(currentPage()).toBe('2')
  pageButton('3').click()
  await Live.settled()
  expect(entries()).toEqual(['Entry 11', 'Entry 12'])
  expect([currentPage(), pageButton('Next »').disabled]).toEqual(['3', true])
  expect(window.location.pathname + window.location.search).toBe('/archive')
})

test("an update re-checks the page's can: middleware: once refused, the click gets a 403 and the page stays", async () => {
  await open('/archive')
  app.make(ConfigRepository).set('archive.open', false)
  const failed = new Promise<number>((resolve) => window.addEventListener('live:request-failed', (event) => resolve((event as CustomEvent<{ status: number }>).detail.status), { once: true }))
  pageButton('Next »').click()
  expect(await failed).toBe(403)
  await Live.settled()
  expect(entries()).toEqual(['Entry 1', 'Entry 2', 'Entry 3', 'Entry 4', 'Entry 5'])
  expect(currentPage()).toBe('1')
})
