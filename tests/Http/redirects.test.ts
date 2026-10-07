import { ConfigRepository, CookieJar, HttpRequest, Router, Session, UrlGenerator } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { HttpRedirector, HttpRedirectResponse } from '@orieljs/http'
import { BaseRouter, BaseUrlGenerator } from '@orieljs/routing'
import { afterEach, describe, expect, test } from 'vitest'
import { fakeRequest } from '../Routing/support'
import { MemorySession, RecordingCookieJar } from './support'

afterEach(() => Container.setInstance(undefined))

function setup(options: { session?: boolean; jar?: boolean } = { session: true }) {
  const root = new Container()
  root.instance(ConfigRepository, new Repository({ app: { url: 'http://app.test' } }))
  const router = new BaseRouter(root)
  router.get('/posts/{post}', () => 'x').name('posts.show')
  root.instance(Router, router)
  root.instance(UrlGenerator, new BaseUrlGenerator(router, root))
  const session = new MemorySession()
  const jar = new RecordingCookieJar()
  if (options.session === true) root.scoped(Session, () => session)
  if (options.jar === true) root.scoped(CookieJar, () => jar)
  const request = (method = 'GET', href = 'http://app.test/current?x=1', headers: Record<string, string> = {}) => {
    const scope = root.createScope()
    const fake = fakeRequest(method, href, headers)
    ;(fake as unknown as { input: () => Record<string, unknown> }).input = () => ({ name: 'Ann' })
    scope.instance(HttpRequest, fake)
    return scope
  }
  return { root, session, jar, request, redirector: new HttpRedirector() }
}

describe('HttpRedirectResponse', () => {
  test('is Responsable: toResponse() gives the status and Location', () => {
    const response = new HttpRedirectResponse('http://app.test/x', 301, { 'X-A': '1' }).header('X-B', '2').toResponse()
    expect([response.status, response.headers.get('location'), response.headers.get('x-a'), response.headers.get('x-b')]).toEqual([
      301, 'http://app.test/x', '1', '2',
    ])
  })

  test('with/withErrors/withInput flash to the session; errors keep other bags', () => {
    const { session, request } = setup()
    request().run(() => {
      session.data.errors = { login: { email: ['Old.'] } }
      new HttpRedirectResponse('/x')
        .with('status', 'Saved!')
        .with({ a: 1 })
        .withErrors({ title: 'Required.', body: ['Too short.', 'Bad.'] })
        .withErrors({ toObject: () => ({ code: ['Wrong.'] }) } as never, 'two')
        .withInput()
    })
    expect(session.data.status).toBe('Saved!')
    expect(session.data.a).toBe(1)
    expect(session.data.errors).toEqual({
      login: { email: ['Old.'] },
      default: { title: ['Required.'], body: ['Too short.', 'Bad.'] },
      two: { code: ['Wrong.'] },
    })
    expect(session.data._old_input).toEqual({ name: 'Ann' })
    expect([...session.flashed].sort()).toEqual(['_old_input', 'a', 'errors', 'status'])
  })

  test('without a session, flashing is skipped silently', () => {
    const { request } = setup({ session: false })
    const redirect = request().run(() => new HttpRedirectResponse('/x').with('a', 1).withErrors({ a: 'b' }).withInput({ c: 1 }))
    expect(redirect.toResponse().status).toBe(302)
  })

  test('withCookie() writes Set-Cookie, with the CookieJar defaults when bound, and never queues', () => {
    const { jar, request } = setup({ jar: true })
    jar.make = (name, value, minutes = 0) => ({
      name, value, minutes, path: '/app', domain: 'app.test', secure: true, httpOnly: true, sameSite: 'strict',
    })
    const withJar = request().run(() => new HttpRedirectResponse('/x').withCookie('theme', 'dark', 10).toResponse())
    expect(withJar.headers.get('set-cookie')).toBe(
      'theme=dark; Path=/app; Domain=app.test; Secure; HttpOnly; SameSite=Strict; Max-Age=600',
    )
    expect(jar.queued()).toEqual([])

    const plain = setup({}).request().run(() => new HttpRedirectResponse('/x').withCookie('a b', 'x;y', 1).toResponse())
    expect(plain.headers.get('set-cookie')).toBe('a%20b=x%3By; Path=/; HttpOnly; SameSite=Lax; Max-Age=60')

    const session = setup({}).request().run(() => new HttpRedirectResponse('/x').withCookie('s', 'v').toResponse())
    expect(session.headers.get('set-cookie')).toBe('s=v; Path=/; HttpOnly; SameSite=Lax')

    const expired = setup({}).request().run(() => new HttpRedirectResponse('/x').withCookie('gone', '', -5).toResponse())
    expect(expired.headers.get('set-cookie')).toBe(
      'gone=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    )
  })
})

describe('HttpRedirector', () => {
  test('to/route/away/refresh build absolute targets', () => {
    const { redirector, request } = setup()
    request().run(() => {
      expect(redirector.to('/home').targetUrl).toBe('http://app.test/home')
      expect(redirector.to('/home', 303).status).toBe(303)
      expect(redirector.route('posts.show', 4).targetUrl).toBe('http://app.test/posts/4')
      expect(redirector.away('https://elsewhere.test').targetUrl).toBe('https://elsewhere.test')
      expect(redirector.refresh().targetUrl).toBe('http://app.test/current?x=1')
    })
  })

  test('back() uses the Referer, then the session previous URL, then the fallback', () => {
    const { redirector, request, session } = setup()
    expect(request('GET', 'http://app.test/a', { referer: 'http://app.test/form' }).run(() => redirector.back().targetUrl)).toBe(
      'http://app.test/form',
    )
    session.previous = 'http://app.test/prev'
    expect(request().run(() => redirector.back().targetUrl)).toBe('http://app.test/prev')
    session.previous = undefined
    expect(request().run(() => redirector.back('/fallback').targetUrl)).toBe('http://app.test/fallback')
  })

  test('guest() remembers the intended GET URL (its path) and intended() pulls it once', () => {
    const { redirector, request, session } = setup()
    const guest = request('GET', 'http://app.test/dashboard?tab=1').run(() => redirector.guest('/login'))
    expect(guest.targetUrl).toBe('http://app.test/login')
    expect(session.data['url.intended']).toBe('/dashboard?tab=1')
    expect(request().run(() => redirector.intended('/home').targetUrl)).toBe('http://app.test/dashboard?tab=1')
    expect(request().run(() => redirector.intended('/home').targetUrl)).toBe('http://app.test/home')
  })

  test('guest() on a JSON or non-GET request remembers the previous URL instead', () => {
    const { redirector, request, session } = setup()
    request('POST', 'http://app.test/posts', { referer: 'http://app.test/posts/create' }).run(() => redirector.guest('/login'))
    expect(session.data['url.intended']).toBe('/posts/create')
    redirector.setIntendedUrl('/ignored-outside-a-request')
    expect(session.data['url.intended']).toBe('/posts/create')
    request().run(() => redirector.setIntendedUrl('/set'))
    expect(session.data['url.intended']).toBe('/set')
  })

  test('the intended URL is stored as a path, so intended() stays on the host serving the app', () => {
    const { redirector, request, session } = setup()
    request('GET', 'http://127.0.0.1:8606/settings/profile?tab=2').run(() => redirector.guest('/login'))
    expect(session.data['url.intended']).toBe('/settings/profile?tab=2')
    expect(request('POST', 'http://127.0.0.1:8606/login').run(() => redirector.intended('/dashboard').targetUrl)).toBe(
      'http://127.0.0.1:8606/settings/profile?tab=2',
    )
    // A Referer from another site keeps only its path: intended() never leaves the app.
    request('POST', 'http://app.test/posts', { referer: 'https://elsewhere.test/phish?x=1' }).run(() => redirector.guest('/login'))
    expect(session.data['url.intended']).toBe('/phish?x=1')
  })

  test('a double-slash path is collapsed, so intended() never leaves the app', () => {
    const { redirector, request, session } = setup()
    request('POST', 'http://app.test/posts', { referer: 'https://elsewhere.test//evil.com/x' }).run(() => redirector.guest('/login'))
    expect(session.data['url.intended']).toBe('/evil.com/x')
    expect(request('POST', 'http://app.test/login').run(() => redirector.intended('/dashboard').targetUrl)).toBe('http://app.test/evil.com/x')
  })

  test('a malformed Referer falls back to the root instead of failing', () => {
    const { redirector, request, session } = setup()
    for (const referer of ['http://[', 'http://exa mple.com']) {
      const response = request('POST', 'http://app.test/posts', { referer }).run(() => redirector.guest('/login'))
      expect(response.targetUrl).toBe('http://app.test/login')
      expect(session.data['url.intended']).toBe('/')
    }
  })
})
