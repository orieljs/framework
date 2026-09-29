import { CookieJar, CookieValuePrefix, parseCookieHeader, parseSetCookie, serializeCookie, withHeaders } from '@orieljs/cookie'
import { describe, expect, test } from 'vitest'

describe('CookieJar', () => {
  test('make() applies the jar defaults (from session config) and per-cookie options', () => {
    const jar = new CookieJar({ path: '/app', domain: 'example.com', secure: true, sameSite: 'strict' })
    expect(jar.make('theme', 'dark', 10)).toEqual({
      name: 'theme', value: 'dark', minutes: 10, path: '/app', domain: 'example.com', secure: true, httpOnly: true, sameSite: 'strict',
    })
    expect(jar.make('a', 'b', 0, { path: '/', httpOnly: false, secure: false, sameSite: 'none' })).toMatchObject({
      path: '/', httpOnly: false, secure: false, sameSite: 'none', minutes: 0,
    })
    expect(new CookieJar().make('a', 'b')).toEqual({
      name: 'a', value: 'b', minutes: 0, path: '/', secure: false, httpOnly: true, sameSite: 'lax',
    })
  })

  test('forever() lasts five years and forget() expires the cookie', () => {
    const jar = new CookieJar()
    expect(jar.forever('remember', 'x').minutes).toBe(576000)
    expect(jar.forget('remember')).toMatchObject({ name: 'remember', value: '', minutes: -2628000 })
  })

  test('queue() keeps one cookie per name and path; queued/hasQueued/queuedCookie/unqueue', () => {
    const jar = new CookieJar()
    jar.queue(jar.make('a', '1'))
    jar.queue(jar.make('a', '2'))
    jar.queue(jar.make('a', '3', 0, { path: '/admin' }))
    jar.queue(jar.make('b', '4'))
    expect(jar.queued().map((c) => `${c.name}=${c.value}@${c.path}`)).toEqual(['a=2@/', 'a=3@/admin', 'b=4@/'])
    expect(jar.hasQueued('a')).toBe(true)
    expect(jar.queuedCookie('a', '/admin')?.value).toBe('3')
    jar.unqueue('a', '/')
    expect(jar.queued().map((c) => c.value)).toEqual(['3', '4'])
    jar.unqueue('a')
    expect(jar.hasQueued('a')).toBe(false)
  })
})

describe('Set-Cookie serialization', () => {
  const jar = new CookieJar()
  const now = Date.UTC(2026, 0, 1)

  test('a persistent cookie gets Expires and Max-Age, and its value is URL-encoded', () => {
    expect(serializeCookie(jar.make('token', 'a b=;', 60, { secure: true }), now)).toBe(
      'token=a%20b%3D%3B; Expires=Thu, 01 Jan 2026 01:00:00 GMT; Max-Age=3600; Path=/; Secure; HttpOnly; SameSite=Lax',
    )
  })

  test('a session cookie has no expiry; domain and SameSite=None are written', () => {
    expect(serializeCookie(jar.make('s', 'v', 0, { domain: 'x.test', sameSite: 'none', httpOnly: false }), now)).toBe(
      's=v; Path=/; Domain=x.test; SameSite=None',
    )
  })

  test('a forgotten cookie is emptied and expired', () => {
    expect(serializeCookie(jar.forget('s'), now)).toBe('s=; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Max-Age=0; Path=/; HttpOnly; SameSite=Lax')
  })

  test('parseSetCookie() splits a header; parseCookieHeader() decodes a Cookie header', () => {
    expect(parseSetCookie('a=x%20y; Path=/; HttpOnly')).toEqual({ name: 'a', value: 'x y', attributes: '; Path=/; HttpOnly' })
    expect(parseSetCookie('flag')).toEqual({ name: 'flag', value: '', attributes: '' })
    expect(parseCookieHeader('a=1; b=x%2Fy; a=2; broken; __proto__=bad')).toEqual({ a: '1', b: 'x/y' })
    expect(parseCookieHeader(undefined)).toEqual({})
  })

  test('withHeaders() copies an immutable response and keeps status and body', async () => {
    const redirect = Response.redirect('http://localhost/next', 302)
    const copy = withHeaders(redirect, (h) => h.append('Set-Cookie', 'a=1'))
    expect(copy.status).toBe(302)
    expect(copy.headers.get('location')).toBe('http://localhost/next')
    expect(copy.headers.getSetCookie()).toEqual(['a=1'])
    expect(await withHeaders(new Response('body', { status: 201 }), () => {}).text()).toBe('body')
  })
})

describe('CookieValuePrefix', () => {
  const key = new Uint8Array(32).fill(0x6b)

  test('matches Laravel: hmac_sha1(name . "v2", key) . "|" (fixture from PHP)', () => {
    expect(CookieValuePrefix.create('XSRF-TOKEN', key)).toBe('b51217a55464d92c2cd53de176a8d01b159248be|')
  })

  test('validate() strips a prefix made with any of the keys and rejects others', () => {
    const value = `${CookieValuePrefix.create('a', key)}hello`
    expect(CookieValuePrefix.validate('a', value, [new Uint8Array(32), key])).toBe('hello')
    expect(CookieValuePrefix.validate('b', value, [key])).toBeUndefined()
    expect(CookieValuePrefix.validate('a', 'short', [key])).toBeUndefined()
    expect(CookieValuePrefix.remove(value)).toBe('hello')
  })
})
