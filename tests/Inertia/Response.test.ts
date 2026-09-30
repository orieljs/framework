import { ConfigRepository, HttpRequest, Session, ViewFactory, type View } from '@orieljs/contracts'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import { IncomingRequest } from '@orieljs/http'
import { InertiaPageResponse, InertiaResponseFactory, SessionKey } from '@orieljs/inertia'
import { beforeEach, describe, expect, test } from 'vitest'
import { MemorySession } from '../Http/support'

let app: Application
let session: MemorySession
const rendered: Array<[string, Record<string, unknown>]> = []

beforeEach(() => {
  app = new Application('/tmp/oriel-inertia-response')
  app.instance(ConfigRepository, new Repository({}))
  session = new MemorySession()
  rendered.splice(0)
  app.instance(ViewFactory, {
    make: (name: string, data: Record<string, unknown> = {}) => {
      rendered.push([name, data])
      return { render: async () => `<html>${name}</html>` } as unknown as View
    },
  } as unknown as ViewFactory)
})

/** Runs `fn` in a request scope for `url`, with the memory session. */
function inRequest<T>(fn: (request: IncomingRequest) => Promise<T>, url = 'http://localhost/posts?page=2', headers: Record<string, string> = {}): Promise<T> {
  const scope = app.createScope()
  const request = new IncomingRequest(new Request(url, { headers }))
  scope.instance(HttpRequest, request)
  scope.instance(Session, session)
  return scope.run(() => fn(request))
}

describe('the page object', () => {
  test('has the component, props, url (path and query) and version', async () => {
    const factory = new InertiaResponseFactory(app)
    factory.version('v1')
    const page = await inRequest((request) => factory.render('Posts/Index', { posts: [] }).toPage(request))
    expect(page).toEqual({ component: 'Posts/Index', props: { posts: [] }, url: '/posts?page=2', version: 'v1' })
  })

  test('the version is a string, empty when there is none', async () => {
    const page = await inRequest((request) => new InertiaResponseFactory(app).render('Home').toPage(request))
    expect(page.version).toBe('')
  })

  test('pulls clearHistory, preserveFragment and flash from the session once', async () => {
    const factory = new InertiaResponseFactory(app)
    session.put(SessionKey.CLEAR_HISTORY, true)
    session.put(SessionKey.PRESERVE_FRAGMENT, true)
    session.put(SessionKey.FLASH_DATA, { saved: 'yes' })
    const first = await inRequest((request) => factory.render('Home').toPage(request))
    expect(first).toMatchObject({ clearHistory: true, preserveFragment: true, flash: { saved: 'yes' } })
    const second = await inRequest((request) => factory.render('Home').toPage(request))
    expect(second).not.toHaveProperty('clearHistory')
    expect(second).not.toHaveProperty('flash')
  })

  test('encryptHistory from the factory or inertia.history.encrypt', async () => {
    const factory = new InertiaResponseFactory(app)
    factory.encryptHistory()
    expect((await inRequest((request) => factory.render('Home').toPage(request))).encryptHistory).toBe(true)
    app.make(ConfigRepository).set('inertia.history.encrypt', true)
    expect((await inRequest((request) => new InertiaResponseFactory(app).render('Home').toPage(request))).encryptHistory).toBe(true)
  })

  test('with() adds props and a custom URL resolver replaces the URL', async () => {
    const factory = new InertiaResponseFactory(app)
    factory.resolveUrlUsing(() => '/custom')
    const page = await inRequest((request) => factory.render('Home', { a: 1 }).with('b', 2).with({ c: 3 }).toPage(request))
    expect(page).toMatchObject({ props: { a: 1, b: 2, c: 3 }, url: '/custom' })
  })
})

describe('responses', () => {
  test('an Inertia visit gets JSON with X-Inertia', async () => {
    const response = await inRequest((request) => new InertiaResponseFactory(app).render('Home').toResponse(request), undefined, { 'X-Inertia': 'true' })
    expect(response.headers.get('X-Inertia')).toBe('true')
    expect(JSON.parse(await response.text())).toMatchObject({ component: 'Home' })
  })

  test('a first visit renders the root view with the page and the view data', async () => {
    const response = await inRequest((request) => new InertiaResponseFactory(app).render('Home').withViewData('title', 'Hi').rootView('layouts.app').toResponse(request))
    expect(await response.text()).toBe('<html>layouts.app</html>')
    expect(rendered[0]![0]).toBe('layouts.app')
    expect(rendered[0]![1]).toMatchObject({ title: 'Hi', page: { component: 'Home' } })
  })

  test('the class carries the component and props types', () => {
    const response: InertiaPageResponse<'Home', { a: number }> = new InertiaResponseFactory(app).render('Home', { a: 1 })
    expect(response.component).toBe('Home')
  })
})

describe('the factory', () => {
  test('a request child reads the root shared props, version and root view, and keeps its own to itself', async () => {
    const root = new InertiaResponseFactory(app)
    root.share('app', 'Oriel')
    root.version(async () => 'v2')
    root.setRootView('shell')
    const child = root.forRequest()
    child.share({ user: 'Ann' })
    expect(child.getShared()).toEqual({ app: 'Oriel', user: 'Ann' })
    expect(root.getShared()).toEqual({ app: 'Oriel' })
    expect(await child.getVersion()).toBe('v2')
    expect(child.getRootView()).toBe('shell')
    child.flushShared()
    expect(child.getShared()).toEqual({ app: 'Oriel' })
  })

  test('share() takes dot keys and getShared() reads them', () => {
    const factory = new InertiaResponseFactory(app)
    factory.share('auth.user', { name: 'Ann' })
    expect(factory.getShared('auth.user.name')).toBe('Ann')
  })

  test('flash() merges into the session flash data', async () => {
    await inRequest(async () => {
      new InertiaResponseFactory(app).flash('a', 1).flash({ b: 2 })
    })
    expect(session.get(SessionKey.FLASH_DATA)).toEqual({ a: 1, b: 2 })
  })

  test('location() is a 409 for Inertia visits and a 302 otherwise', async () => {
    const factory = new InertiaResponseFactory(app)
    const inertia = await inRequest(async () => factory.location('https://example.com'), undefined, { 'X-Inertia': 'true' })
    expect([inertia.status, inertia.headers.get('X-Inertia-Location')]).toEqual([409, 'https://example.com'])
    const plain = await inRequest(async () => factory.location('https://example.com'))
    expect([plain.status, plain.headers.get('Location')]).toEqual([302, 'https://example.com'])
  })
})
