import { Encrypter, HttpRequest } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { cookieHeader, decryptCookie, encryptCookie, flatten, isExpired, responseCookies } from '@orieljs/testing'
import { describe, expect, test } from 'vitest'
import { FakeEncrypter, KernelTest } from './support/app'

const t = KernelTest.boot()

const echo = async (request: Request) =>
  Response.json({
    method: request.method,
    url: request.url,
    headers: Object.fromEntries(request.headers),
    body: request.method === 'GET' || request.method === 'HEAD' ? null : await request.text(),
  })

describe('dispatch', () => {
  test('requests run through the bound HttpKernel inside a request scope', async () => {
    let scoped = false
    t.kernel.on('GET', '/', () => {
      const scope = currentContainer()
      scoped = scope !== undefined && scope !== t.app
      return new Response('home')
    })
    const response = await t.get('/')
    response.assertOk().assertSee('home')
    expect(scoped).toBe(true)
    expect(t.app.bound(HttpRequest)).toBe(false)
  })

  test('terminate() gets the same Request object that was handled', async () => {
    t.kernel.on('GET', '/x', () => new Response('x'))
    await t.get('/x')
    expect(t.kernel.terminated).toHaveLength(1)
    expect(t.kernel.terminated[0]![0]).toBe(t.kernel.handled[0])
  })

  test('relative URIs use app.url; absolute ones are kept', async () => {
    t.kernel.on('GET', '/a', echo)
    expect((await t.get('/a')).json('url')).toBe('http://oriel.test/a')
    expect((await t.get('https://other.test/a?x=1')).json('url')).toBe('https://other.test/a?x=1')
  })

  test('the client address is 127.0.0.1 (read by Http\'s request.ip())', async () => {
    let ip: string | undefined
    t.kernel.on('GET', '/ip', (request) => {
      ip = (globalThis as unknown as Record<symbol, WeakMap<Request, string>>)[Symbol.for('oriel:http.client-address')]!.get(request)
      return new Response('')
    })
    await t.get('/ip')
    expect(ip).toBe('127.0.0.1')
  })
})

describe('bodies', () => {
  test('post() sends form data with PHP-style bracket keys', async () => {
    t.kernel.on('POST', '/f', echo)
    const response = await t.post('/f', { name: 'Ann', user: { roles: ['a', 'b'] }, agree: true, skip: undefined, none: null })
    expect(response.json('headers.content-type')).toContain('application/x-www-form-urlencoded')
    expect(decodeURIComponent(response.json<string>('body'))).toBe('name=Ann&user[roles][0]=a&user[roles][1]=b&agree=1&none=')
  })

  test('files switch the body to multipart', async () => {
    t.kernel.on('POST', '/upload', async (request) => {
      const form = await request.formData()
      const file = form.get('avatar') as File
      return Response.json({ name: file.name, size: file.size, title: form.get('title') })
    })
    const response = await t.post('/upload', { title: 'Me', avatar: new File(['12345'], 'me.png', { type: 'image/png' }) })
    response.assertJson({ name: 'me.png', size: 5, title: 'Me' })
  })

  test('the *Json methods send a JSON body and Accept header; GET data goes in the query', async () => {
    t.kernel.on('PUT', '/j', echo).on('GET', '/search', echo)
    const put = await t.putJson('/j', { a: [1, { b: 2 }] })
    expect(put.json('headers.content-type')).toBe('application/json')
    expect(put.json('headers.accept')).toBe('application/json')
    expect(JSON.parse(put.json<string>('body'))).toEqual({ a: [1, { b: 2 }] })
    const get = await t.json('GET', '/search', { q: 'oriel', page: 2 })
    expect(get.json('url')).toBe('http://oriel.test/search?q=oriel&page=2')
    for (const method of ['postJson', 'patchJson', 'deleteJson'] as const) {
      t.kernel.on(method.replace('Json', '').toUpperCase(), '/j', echo)
      expect((await t[method]('/j', { x: 1 })).json('method')).toBe(method.replace('Json', '').toUpperCase())
    }
  })

  test('flatten() skips undefined, turns booleans into 1/0 and dates into ISO strings', () => {
    expect(flatten({ a: undefined, b: false, c: new Date(Date.UTC(2026, 0, 1)), d: { e: 1n } })).toEqual([
      ['b', '0'],
      ['c', '2026-01-01T00:00:00.000Z'],
      ['d[e]', '1'],
    ])
  })
})

describe('headers and state', () => {
  test('withHeaders/withHeader/withToken/withBasicAuth/withoutToken/from persist for the test', async () => {
    t.kernel.on('GET', '/h', echo)
    t.withHeaders({ 'X-One': '1' }).withHeader('X-Two', '2').withToken('abc').from('/previous')
    const headers = (await t.get('/h', { 'X-Three': '3' })).json<Record<string, string>>('headers')
    expect(headers).toMatchObject({ 'x-one': '1', 'x-two': '2', 'x-three': '3', authorization: 'Bearer abc', referer: '/previous' })
    t.withBasicAuth('ann', 'secret')
    expect((await t.get('/h')).json('headers.authorization')).toBe(`Basic ${Buffer.from('ann:secret').toString('base64')}`)
    t.withoutToken()
    expect((await t.get('/h')).json('headers.authorization')).toBeUndefined()
    t.withHeader('authorization', 'Bearer lower').withHeader('AUTHORIZATION', 'Bearer upper')
    t.withoutToken()
    expect((await t.get('/h')).json('headers.authorization')).toBeUndefined()
  })

  test('the next test starts with a clean client', async () => {
    t.kernel.on('GET', '/h', echo)
    expect((await t.get('/h')).json('headers.x-one')).toBeUndefined()
  })
})

describe('cookies', () => {
  test('the cookie helpers are exported: responseCookies, isExpired, cookieHeader', () => {
    const headers = new Headers()
    headers.append('Set-Cookie', 'a=1; Path=/')
    headers.append('Set-Cookie', 'b=; Max-Age=0')
    const cookies = responseCookies(new Response('', { headers }))
    expect(cookies.map((cookie) => [cookie.name, isExpired(cookie)])).toEqual([['a', false], ['b', true]])
    expect(cookieHeader(new Map([['a', '1'], ['x y', 'z;']]))).toBe('a=1; x%20y=z%3B')
  })

  test('withCookie encrypts like EncryptCookies when an Encrypter is bound; withUnencryptedCookie does not', async () => {
    const encrypter = new FakeEncrypter()
    t.app.instance(Encrypter, encrypter)
    let cookie = ''
    t.kernel.on('GET', '/c', (request) => {
      cookie = request.headers.get('cookie') ?? ''
      return new Response('')
    })
    await t.withCookie('theme', 'dark').withUnencryptedCookie('plain', 'yes').get('/c')
    const parts = Object.fromEntries(cookie.split('; ').map((part) => part.split('=').map(decodeURIComponent) as [string, string]))
    expect(parts.plain).toBe('yes')
    expect(parts.theme).not.toBe('dark')
    expect(decryptCookie(encrypter, 'theme', parts.theme!)).toBe('dark')
    expect(decryptCookie(encrypter, 'other', parts.theme!)).toBeUndefined()
    expect(decryptCookie(encrypter, 'theme', encryptCookie(encrypter, 'theme', 'x'))).toBe('x')
  })

  test('without an Encrypter, cookies are sent as given', async () => {
    let cookie = ''
    t.kernel.on('GET', '/c', (request) => {
      cookie = request.headers.get('cookie') ?? ''
      return new Response('')
    })
    await t.withCookies({ a: '1', 'b c': 'x;y' }).get('/c')
    expect(cookie).toBe('a=1; b%20c=x%3By')
  })

  test('cookies the app sets are sent back on later requests; deleted ones are dropped', async () => {
    const seen: string[] = []
    t.kernel
      .on('GET', '/set', () => {
        const headers = new Headers()
        headers.append('Set-Cookie', 'session=abc%3D%3D; Path=/; HttpOnly')
        headers.append('Set-Cookie', 'flag=1; Path=/')
        return new Response('', { headers })
      })
      .on('GET', '/forget', () => new Response('', { headers: { 'Set-Cookie': 'flag=; Max-Age=0; Path=/' } }))
      .on('GET', '/read', (request) => {
        seen.push(request.headers.get('cookie') ?? '')
        return new Response('')
      })
    await t.get('/set')
    await t.get('/read')
    await t.get('/forget')
    await t.get('/read')
    expect(seen).toEqual(['session=abc%3D%3D; flag=1', 'session=abc%3D%3D'])
  })
})

describe('redirects', () => {
  test('followingRedirects() follows with GET to the final response', async () => {
    t.kernel
      .on('POST', '/login', () => new Response(null, { status: 302, headers: { Location: 'http://oriel.test/step' } }))
      .on('GET', '/step', () => new Response(null, { status: 303, headers: { Location: '/dashboard' } }))
      .on('GET', '/dashboard', () => new Response('dashboard'))
    ;(await t.post('/login')).assertRedirect('/step')
    const response = await t.followingRedirects().post('/login')
    response.assertOk().assertSee('dashboard')
    expect(t.kernel.handled.map((request) => `${request.method} ${new URL(request.url).pathname}`)).toEqual([
      'POST /login',
      'POST /login',
      'GET /step',
      'GET /dashboard',
    ])
  })

  test('a redirect loop fails instead of hanging', async () => {
    t.kernel.on('GET', '/loop', () => new Response(null, { status: 302, headers: { Location: '/loop' } }))
    await expect(t.followingRedirects().get('/loop')).rejects.toThrow('Too many redirects')
  })
})
