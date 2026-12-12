import { HttpResponse } from '@orieljs/support'
import { CookieJar as CookieJarToken, Encrypter as EncrypterToken, HttpRequest, type Next } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { AddQueuedCookiesToResponse, CookieJar, CookieValuePrefix, EncryptCookies, parseSetCookie } from '@orieljs/cookie'
import { Encrypter, MissingAppKeyError } from '@orieljs/encryption'
import { afterEach, describe, expect, test } from 'vitest'
import { fakeRequest, type FakeRequestOptions } from './support'

const encrypter = new Encrypter(new Uint8Array(32).fill(5))

function setup(options: FakeRequestOptions = {}, using: Encrypter = encrypter) {
  const root = new Container()
  root.instance(EncrypterToken, using)
  root.scoped(CookieJarToken, () => new CookieJar())
  const scope = root.createScope()
  const request = fakeRequest(options)
  scope.instance(HttpRequest, request)
  return { scope, request, jar: () => scope.make(CookieJarToken) }
}

/** What Laravel puts in a browser cookie: encrypt(prefix . value, serialize: false). */
const laravelCookie = (name: string, value: string) =>
  encodeURIComponent(encrypter.encrypt(CookieValuePrefix.create(name, encrypter.getKey()) + value, false))

afterEach(() => EncryptCookies.flushState())

describe('EncryptCookies without APP_KEY', () => {
  function withoutKey(options: FakeRequestOptions = {}) {
    const root = new Container()
    root.bind(EncrypterToken, () => {
      throw new MissingAppKeyError()
    })
    const scope = root.createScope()
    const request = fakeRequest(options)
    scope.instance(HttpRequest, request)
    return { scope, request }
  }

  test('a request with no cookies and a response that sets none needs no APP_KEY', async () => {
    const { scope, request } = withoutKey()

    const response = await scope.run(() => new EncryptCookies().handle(request, async () => new HttpResponse('ok')))

    expect(await response.text()).toBe('ok')
  })

  test('a cookie the app never set reads as absent without APP_KEY', async () => {
    const { scope, request } = withoutKey({ headers: { cookie: '_ga=GA1.2.3' } })
    let seen: string | undefined = 'unread'

    const response = await scope.run(() =>
      new EncryptCookies().handle(request, async (r) => {
        seen = r.cookie('_ga')
        return new HttpResponse('ok')
      }),
    )

    expect(response.status).toBe(200)
    expect(seen).toBeUndefined()
  })

  test('a cookie excepted from encryption is still read without APP_KEY', async () => {
    const { scope, request } = withoutKey({ headers: { cookie: 'appearance=dark' } })
    EncryptCookies.except('appearance')
    let seen: string | undefined

    await scope.run(() =>
      new EncryptCookies().handle(request, async (r) => {
        seen = r.cookie('appearance')
        return new HttpResponse('ok')
      }),
    )

    expect(seen).toBe('dark')
  })

  test('a response that sets a cookie without APP_KEY throws MissingAppKeyError', async () => {
    const { scope, request } = withoutKey()

    const running = scope.run(() =>
      new EncryptCookies().handle(request, async () => new HttpResponse('ok', { headers: { 'Set-Cookie': 'theme=dark; Path=/' } })),
    )

    await expect(running).rejects.toBeInstanceOf(MissingAppKeyError)
  })
})

describe('EncryptCookies', () => {
  test('decrypts request cookies, drops ones that fail or carry another cookie\'s prefix, keeps excepted ones', async () => {
    const swapped = laravelCookie('other', 'stolen')
    const { scope, request } = setup({
      headers: { cookie: `good=${laravelCookie('good', 'yes')}; bad=plain; swapped=${swapped}; open=raw` },
    })
    class Middleware extends EncryptCookies {
      protected override except = ['open']
    }
    let seen: Record<string, string> = {}
    const next: Next = async (r) => {
      seen = { good: r.cookie('good') ?? '-', bad: r.cookie('bad') ?? '-', swapped: r.cookie('swapped') ?? '-', open: r.cookie('open') ?? '-' }
      return new HttpResponse('ok')
    }
    await scope.run(() => new Middleware().handle(request, next))
    expect(seen).toEqual({ good: 'yes', bad: '-', swapped: '-', open: 'raw' })
  })

  test('encrypts every Set-Cookie value (with the name prefix) except excepted names, keeping attributes', async () => {
    EncryptCookies.except('public')
    const { scope, request } = setup()
    const next: Next = async () => {
      const response = Response.redirect('http://localhost/home', 302)
      const headers = new Headers(response.headers)
      headers.append('Set-Cookie', 'theme=dark; Path=/; HttpOnly')
      headers.append('Set-Cookie', 'public=visible; Path=/')
      return new HttpResponse(null, { status: 302, headers })
    }
    const response = await scope.run(() => new EncryptCookies().handle(request, next))
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe('http://localhost/home')
    const [theme, open] = response.headers.getSetCookie()
    expect(open).toBe('public=visible; Path=/')
    const parsed = parseSetCookie(theme!)
    expect(parsed.attributes).toBe('; Path=/; HttpOnly')
    expect(CookieValuePrefix.validate('theme', encrypter.decrypt<string>(parsed.value, false), [encrypter.getKey()])).toBe('dark')
  })

  test('cookies written onto the response and queued cookies are each encrypted once; deletions stay as they are', async () => {
    const { scope, request, jar } = setup()
    const response = await scope.run(() =>
      new EncryptCookies().handle(request, (r) =>
        new AddQueuedCookiesToResponse().handle(r, async () => {
          jar().queue(jar().make('queued', 'q', 10))
          jar().queue(jar().forget('old'))
          // What Http's RedirectResponse.withCookie() writes (it never queues).
          const headers = new Headers({ location: '/home' })
          headers.append('Set-Cookie', 'flash=hello; Path=/; HttpOnly; SameSite=Lax; Max-Age=600')
          headers.append('Set-Cookie', 'gone=; Path=/; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT')
          return new HttpResponse(null, { status: 302, headers })
        }),
      ),
    )
    const cookies = Object.fromEntries(response.headers.getSetCookie().map((header) => [parseSetCookie(header).name, header]))
    expect(Object.keys(cookies).sort()).toEqual(['flash', 'gone', 'old', 'queued'])
    for (const [name, plain] of [['flash', 'hello'], ['queued', 'q']] as const) {
      const once = encrypter.decrypt<string>(parseSetCookie(cookies[name]!).value, false)
      expect(CookieValuePrefix.validate(name, once, [encrypter.getKey()])).toBe(plain)
    }
    expect(parseSetCookie(cookies.flash!).attributes).toBe('; Path=/; HttpOnly; SameSite=Lax; Max-Age=600')
    expect(cookies.gone).toBe('gone=; Path=/; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT')
    expect(parseSetCookie(cookies.old!).value).toBe('')
  })

  test('a cookie listed in except stays plain, whether written onto the response or queued', async () => {
    class Middleware extends EncryptCookies {
      protected override except = ['direct', 'queued']
    }
    const { scope, request, jar } = setup()
    const response = await scope.run(() =>
      new Middleware().handle(request, (r) =>
        new AddQueuedCookiesToResponse().handle(r, async () => {
          jar().queue(jar().make('queued', 'q', 10))
          return new HttpResponse('ok', { headers: { 'Set-Cookie': 'direct=visible; Path=/; SameSite=Lax' } })
        }),
      ),
    )
    const values = response.headers.getSetCookie().map((header) => [parseSetCookie(header).name, parseSetCookie(header).value])
    expect(Object.fromEntries(values)).toEqual({ direct: 'visible', queued: 'q' })
  })

  test('a response without cookies is returned untouched', async () => {
    const { scope, request } = setup()
    const response = new HttpResponse('x')
    expect(await scope.run(() => new EncryptCookies().handle(request, async () => response))).toBe(response)
  })
})

describe('EncryptCookies across requests', () => {
  const SESSION = 'Kq3vT0d6Rk2yW8pN1bX5sZ7fH9jL4mC6aE2gU0iO'
  // What the code wrote before cookie encryption got cheaper, for oriel_session = SESSION: under the test key (5s),
  // and under a second key (6s). The format stays, so these keep reading.
  const UNDER_KEY_5 = 'eyJpdiI6IjZMVmlhNGpLSUpBWTRxTEEiLCJ2YWx1ZSI6IjZKQkFIK1FmNVA2MEJ2UVYxOTVqaDI1b2NpODU0aXNJSHZLYmN4R2FwK0dEYzNsc0tmZGxQWGh3VFdTNEYvVlIvOHFxT1Fsc0JGc0F3OG5Qc2I0S2s4c29PRTZPeU5vUVAwTzJxWDExcm9iaSIsIm1hYyI6IiIsInRhZyI6InJTVVNQdUU2d3cwUjYvMDdoaVlCVVE9PSJ9'
  const UNDER_KEY_6 = 'eyJpdiI6InpyZ2s5YWVDU3o2YnBmcnYiLCJ2YWx1ZSI6Iks1ZWZDMHY1eXQ3aWdMRkNRMEQwWk1YbHJFaGZnU2N3RjdjR2U2b1h3L2FhZmNYUnBySi9Mak9kTmlrUDEzZXZCeTc0TnQ0SHVEbDU3OUFzYlExVjExVWNQVE5IRTdIZHQxR0s0eEpnbWJPUCIsIm1hYyI6IiIsInRhZyI6InBDcE00WmpVNzhTd09oOVJPMmFmR2c9PSJ9'

  /** One request carrying `cookie`: what oriel_session read as, and the Set-Cookie the app's `write` produced. */
  async function visit(cookie: string, using: Encrypter = encrypter, write?: (read: string | undefined) => string | undefined) {
    const { scope, request } = setup({ headers: { cookie } }, using)
    let read: string | undefined
    const response = await scope.run(() =>
      new EncryptCookies().handle(request, async (r) => {
        read = r.cookie('oriel_session')
        const value = write?.(read)
        return new HttpResponse('ok', value === undefined ? {} : { headers: { 'Set-Cookie': `oriel_session=${value}; Path=/; HttpOnly; SameSite=Lax` } })
      }),
    )
    const header = response.headers.getSetCookie()[0]
    return { read, sent: header === undefined ? undefined : parseSetCookie(header) }
  }

  test('a cookie written before this change still reads', async () => {
    expect((await visit(`oriel_session=${UNDER_KEY_5}`)).read).toBe(SESSION)
  })

  test('a cookie under a previous key reads, and goes back encrypted under the current key', async () => {
    const rotated = new Encrypter(new Uint8Array(32).fill(5)).previousKeys([new Uint8Array(32).fill(6)])
    const { read, sent } = await visit(`oriel_session=${UNDER_KEY_6}`, rotated, (value) => value)
    expect(read).toBe(SESSION)
    const currentOnly = new Encrypter(new Uint8Array(32).fill(5))
    expect(CookieValuePrefix.validate('oriel_session', currentOnly.decrypt<string>(sent!.value, false), [currentOnly.getKey()])).toBe(SESSION)
    expect(sent!.attributes).toBe('; Path=/; HttpOnly; SameSite=Lax')
  })

  test('a tampered cookie, or a valid one sent under another name, reads as absent, the second time too', async () => {
    const tampered = `${UNDER_KEY_5.slice(0, 40)}${UNDER_KEY_5[40] === 'A' ? 'B' : 'A'}${UNDER_KEY_5.slice(41)}`
    for (let time = 0; time < 2; time++) {
      expect((await visit(`oriel_session=${tampered}`)).read).toBeUndefined()
      const { scope, request } = setup({ headers: { cookie: `other=${UNDER_KEY_5}` } })
      let other: string | undefined = 'unset'
      await scope.run(() =>
        new EncryptCookies().handle(request, async (r) => {
          other = r.cookie('other')
          return new HttpResponse('ok')
        }),
      )
      expect(other).toBeUndefined()
      // The genuine cookie under its own name reads in between, so a cache of it can't leak to the others.
      expect((await visit(`oriel_session=${UNDER_KEY_5}`)).read).toBe(SESSION)
    }
  })

  test('after previousKeys() drops a key on a running encrypter, a cookie under it reads as absent', async () => {
    const rotated = new Encrypter(new Uint8Array(32).fill(5)).previousKeys([new Uint8Array(32).fill(6)])
    expect((await visit(`oriel_session=${UNDER_KEY_6}`, rotated)).read).toBe(SESSION)
    rotated.previousKeys([])
    expect((await visit(`oriel_session=${UNDER_KEY_6}`, rotated)).read).toBeUndefined()
  })

  test('a changed value goes out freshly encrypted', async () => {
    const { sent } = await visit(`oriel_session=${UNDER_KEY_5}`, encrypter, () => 'a-new-session-id')
    expect(sent!.value).not.toBe(decodeURIComponent(UNDER_KEY_5))
    expect(CookieValuePrefix.validate('oriel_session', encrypter.decrypt<string>(sent!.value, false), [encrypter.getKey()])).toBe('a-new-session-id')
  })

  test('an unchanged cookie read with the current key goes back with the ciphertext the browser sent', async () => {
    const { sent } = await visit(`oriel_session=${UNDER_KEY_5}`, encrypter, (value) => value)
    expect(sent!.value).toBe(decodeURIComponent(UNDER_KEY_5))
    expect(sent!.attributes).toBe('; Path=/; HttpOnly; SameSite=Lax')
  })

  test('name prefixes stay right past the names each key keeps', () => {
    const key = new Uint8Array(32).fill(9)
    for (let i = 0; i < 150; i++) {
      const name = `made_up_${i}`
      const prefixed = `${CookieValuePrefix.create(name, key)}value`
      expect(CookieValuePrefix.validate(name, prefixed, [key])).toBe('value')
      expect(CookieValuePrefix.validate(`other_${i}`, prefixed, [key])).toBeUndefined()
    }
  })
})

describe('AddQueuedCookiesToResponse', () => {
  test('writes the scope\'s queued cookies onto the response', async () => {
    const { scope, request, jar } = setup()
    const response = await scope.run(() =>
      new AddQueuedCookiesToResponse().handle(request, async () => {
        jar().queue(jar().make('a', '1', 10))
        jar().queue(jar().forget('b'))
        return new HttpResponse('ok', { status: 201 })
      }),
    )
    expect(response.status).toBe(201)
    expect(await response.text()).toBe('ok')
    expect(response.headers.getSetCookie().map((c) => c.split(';')[0])).toEqual(['a=1', 'b='])
  })

  test('two request scopes have separate jars', () => {
    const root = new Container()
    root.scoped(CookieJarToken, () => new CookieJar())
    const one = root.createScope()
    const two = root.createScope()
    one.make(CookieJarToken).queue(new CookieJar().make('x', '1'))
    expect(two.make(CookieJarToken).queued()).toEqual([])
    expect(() => root.make(CookieJarToken)).toThrow(/outside a scope/)
  })
})
