import {
  AuthFactory,
  CurrentRoute,
  FilesystemManager,
  Session,
  ValidationFactory,
  type Filesystem,
  type Rules,
  type UploadedFile,
  type Validator,
} from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { FormUploadedFile, IncomingRequest, ipMatches, setClientAddress } from '@orieljs/http'
import { RouteDefinition } from '@orieljs/routing'
import { afterEach, describe, expect, test } from 'vitest'
import { MemorySession } from './support'

afterEach(() => Container.setInstance(undefined))

const request = (url = 'http://localhost/x', init?: RequestInit, trustedProxies: string[] = []) =>
  new IncomingRequest(new Request(url, init), { trustedProxies })

describe('uploaded files', () => {
  test('extension() guesses from the MIME type, then the client name; hashName() is 40 chars plus extension', () => {
    const png = new FormUploadedFile(new File(['x'], 'photo.PNG', { type: 'image/png' }))
    expect([png.clientName, png.mimeType, png.size, png.extension(), png.clientExtension()]).toEqual([
      'photo.PNG', 'image/png', 1, 'png', 'png',
    ])
    expect(png.hashName()).toMatch(/^[A-Za-z0-9]{40}\.png$/)
    const unknown = new FormUploadedFile(new File(['x'], 'data.custom'))
    expect([unknown.mimeType, unknown.extension()]).toEqual(['application/octet-stream', 'custom'])
  })

  test('store() and storeAs() go through the FilesystemManager disk', async () => {
    const calls: unknown[] = []
    const disk = {
      putFile: async (directory: string, file: UploadedFile) => (calls.push(['putFile', directory, file.clientName]), `${directory}/hash.txt`),
      putFileAs: async (directory: string, file: UploadedFile, name: string) => (calls.push(['putFileAs', directory, name]), `${directory}/${name}`),
    } as unknown as Filesystem
    const root = new Container()
    root.instance(FilesystemManager, { disk: (name?: string) => (calls.push(['disk', name]), disk) } as unknown as FilesystemManager)
    const file = new FormUploadedFile(new File(['hello'], 'a.txt', { type: 'text/plain' }))
    expect(await root.run(() => file.store('avatars', 's3'))).toBe('avatars/hash.txt')
    expect(await root.run(() => file.storeAs('docs', 'b.txt'))).toBe('docs/b.txt')
    expect(await file.text()).toBe('hello')
    expect(calls).toEqual([['disk', 's3'], ['putFile', 'avatars', 'a.txt'], ['disk', undefined], ['putFileAs', 'docs', 'b.txt']])
  })
})

describe('route, session, user and validate', () => {
  test('route() and routeIs() read the current route from the request scope', () => {
    const route = new RouteDefinition(['GET'], 'posts/{post}', () => 'x').name('posts.show')
    const scope = new Container().createScope()
    const post = { id: 1 }
    scope.instance(CurrentRoute, { route, parameters: { post }, middleware: [] })
    const r = request()
    expect(scope.run(() => r.route('post'))).toBe(post)
    expect(scope.run(() => r.route())).toEqual({ post })
    expect(scope.run(() => [r.routeIs('posts.*'), r.routeIs('users.*', 'posts.show'), r.routeIs('admin.*')])).toEqual([true, true, false])
    expect(r.route('post')).toBeUndefined()
    expect(r.routeIs('posts.*')).toBe(false)
  })

  test('session() resolves the scoped Session; user() uses the resolver set by auth', async () => {
    const root = new Container()
    const session = new MemorySession()
    root.scoped(Session, () => session)
    const r = request()
    expect(root.createScope().run(() => r.session())).toBe(session)
    expect(await r.user()).toBeUndefined()
    r.setUserResolver((guard) => ({ name: 'Ann', guard }))
    expect(await r.user('token')).toEqual({ name: 'Ann', guard: 'token' })
    r.setUserResolver(async (guard) => ({ name: 'Bea', guard }))
    expect(await r.user()).toEqual({ name: 'Bea', guard: undefined })
  })

  test('user() with no resolver set resolves the user lazily through the scope\'s guard, default or named', async () => {
    const root = new Container()
    const asked: Array<string | undefined> = []
    root.instance(AuthFactory, {
      guard: (name?: string) => ({ user: async () => (asked.push(name), name === 'admin' ? undefined : { name: 'Ann', guard: name }) }),
    } as unknown as AuthFactory)
    const r = request()
    const scope = root.createScope()
    expect(await scope.run(() => r.user())).toEqual({ name: 'Ann', guard: undefined })
    expect(await scope.run(() => r.user('token'))).toEqual({ name: 'Ann', guard: 'token' })
    expect(await scope.run(() => r.user('admin'))).toBeUndefined()
    expect(asked).toEqual([undefined, 'token', 'admin'])
  })

  test('user() is undefined when the app has no auth', async () => {
    const r = request()
    expect(await new Container().createScope().run(() => r.user())).toBeUndefined()
  })

  test('validate() passes all() to the ValidationFactory and returns validated()', async () => {
    const seen: unknown[] = []
    const root = new Container()
    root.instance(ValidationFactory, {
      make: (data: Record<string, unknown>, rules: Rules, messages?: Record<string, string>, attributes?: Record<string, string>) => {
        seen.push([data, rules, messages, attributes])
        return { validated: async () => ({ title: data.title }) } as unknown as Validator
      },
      extend: () => undefined,
    })
    const r = await request('http://localhost/x?page=1', {
      method: 'POST',
      body: JSON.stringify({ title: 'Hi' }),
      headers: { 'content-type': 'application/json' },
    }).load()
    const data = await root.run(() => r.validate({ title: 'required' }, { required: 'Needed' }, { title: 'Title' }))
    expect(data).toEqual({ title: 'Hi' })
    expect(seen).toEqual([[{ page: '1', title: 'Hi' }, { title: 'required' }, { required: 'Needed' }, { title: 'Title' }]])
  })
})

describe('client address and trusted proxies', () => {
  test('ipMatches supports exact addresses, IPv4 CIDRs, IPv4-mapped IPv6 and *', () => {
    expect(ipMatches('10.1.2.3', ['10.0.0.0/8'])).toBe(true)
    expect(ipMatches('::ffff:10.1.2.3', ['10.0.0.0/8'])).toBe(true)
    expect(ipMatches('11.1.2.3', ['10.0.0.0/8'])).toBe(false)
    expect(ipMatches('::1', ['::1'])).toBe(true)
    expect(ipMatches('1.2.3.4', ['*'])).toBe(true)
  })

  test('ip() is the socket address unless the socket is a trusted proxy', () => {
    const plain = request('http://localhost/x', { headers: { 'x-forwarded-for': '6.6.6.6' } })
    expect(plain.ip()).toBeUndefined()
    setClientAddress(plain.raw, '::ffff:203.0.113.9')
    expect(plain.ip()).toBe('203.0.113.9')

    const proxied = request('http://localhost/x', { headers: { 'x-forwarded-for': '6.6.6.6, 198.51.100.7, 10.0.0.2' } }, ['10.0.0.0/8'])
    setClientAddress(proxied.raw, '10.0.0.1')
    expect(proxied.ip()).toBe('198.51.100.7')
  })

  test('root(), url() and secure() honour X-Forwarded-Proto/Host from trusted proxies only', () => {
    const headers = { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'example.com' }
    const trusted = request('http://internal:8000/a/', { headers }, ['*'])
    setClientAddress(trusted.raw, '10.0.0.1')
    expect([trusted.root(), trusted.url(), trusted.secure()]).toEqual(['https://example.com', 'https://example.com/a', true])
    const untrusted = request('http://internal:8000/a', { headers })
    setClientAddress(untrusted.raw, '10.0.0.1')
    expect(untrusted.url()).toBe('http://internal:8000/a')
  })
})
