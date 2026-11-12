import { CookieJar as CookieJarToken, Encrypter as EncrypterToken, HttpRequest, type Next } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { AddQueuedCookiesToResponse, CookieJar, CookieValuePrefix, EncryptCookies, parseSetCookie } from '@orieljs/cookie'
import { Encrypter, MissingAppKeyError } from '@orieljs/encryption'
import { afterEach, describe, expect, test } from 'vitest'
import { fakeRequest, type FakeRequestOptions } from './support'

const encrypter = new Encrypter(new Uint8Array(32).fill(5))

function setup(options: FakeRequestOptions = {}) {
  const root = new Container()
  root.instance(EncrypterToken, encrypter)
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

    const response = await scope.run(() => new EncryptCookies().handle(request, async () => new Response('ok')))

    expect(await response.text()).toBe('ok')
  })

  test('a cookie the app never set reads as absent without APP_KEY', async () => {
    const { scope, request } = withoutKey({ headers: { cookie: '_ga=GA1.2.3' } })
    let seen: string | undefined = 'unread'

    const response = await scope.run(() =>
      new EncryptCookies().handle(request, async (r) => {
        seen = r.cookie('_ga')
        return new Response('ok')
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
        return new Response('ok')
      }),
    )

    expect(seen).toBe('dark')
  })

  test('a response that sets a cookie without APP_KEY throws MissingAppKeyError', async () => {
    const { scope, request } = withoutKey()

    const running = scope.run(() =>
      new EncryptCookies().handle(request, async () => new Response('ok', { headers: { 'Set-Cookie': 'theme=dark; Path=/' } })),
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
      return new Response('ok')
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
      return new Response(null, { status: 302, headers })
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
          return new Response(null, { status: 302, headers })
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
          return new Response('ok', { headers: { 'Set-Cookie': 'direct=visible; Path=/; SameSite=Lax' } })
        }),
      ),
    )
    const values = response.headers.getSetCookie().map((header) => [parseSetCookie(header).name, parseSetCookie(header).value])
    expect(Object.fromEntries(values)).toEqual({ direct: 'visible', queued: 'q' })
  })

  test('a response without cookies is returned untouched', async () => {
    const { scope, request } = setup()
    const response = new Response('x')
    expect(await scope.run(() => new EncryptCookies().handle(request, async () => response))).toBe(response)
  })
})

describe('AddQueuedCookiesToResponse', () => {
  test('writes the scope\'s queued cookies onto the response', async () => {
    const { scope, request, jar } = setup()
    const response = await scope.run(() =>
      new AddQueuedCookiesToResponse().handle(request, async () => {
        jar().queue(jar().make('a', '1', 10))
        jar().queue(jar().forget('b'))
        return new Response('ok', { status: 201 })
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
