// First: the browser globals must exist before the Live client loads.
import { visit } from '../../InertiaClient/conformance/browser'
import { join } from 'node:path'
import { Application, LiveServiceProvider, serve, type RunningServer } from '@orieljs/framework'
import { Live } from '@orieljs/live-client'
import { afterAll, afterEach, beforeAll, expect, test } from 'vitest'

let app: Application
let server: RunningServer

beforeAll(async () => {
  // The default providers only: LiveServiceProvider comes from defaultProviders().
  app = await Application.configure({ basePath: join(import.meta.dirname, 'app') })
    .withRouting({ web: 'routes/web.ts' })
    .create()
  server = await serve(app, { port: 0, hostname: '127.0.0.1', signals: false, publicPath: false, onListen: () => undefined })
})
afterAll(async () => {
  await server.close()
  await app.terminate()
})
afterEach(() => Live.stop())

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
