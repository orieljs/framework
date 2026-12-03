import { createHmac, randomBytes } from 'node:crypto'
import { ConfigRepository, Encrypter as EncrypterToken, HttpRequest, UrlGenerator, type Middleware } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Encrypter } from '@orieljs/encryption'
import { IncomingRequest } from '@orieljs/http'
import { BaseRouter, BaseUrlGenerator, InvalidUrlSignatureError, RoutingError, ValidateSignature } from '@orieljs/routing'
import { afterEach, describe, expect, test } from 'vitest'
import { ExceptionHandler, fakeRequest, makeRouterApp, recordingHandler, send } from './support'

afterEach(() => Container.setInstance(undefined))

const KEY = randomBytes(32)

function setup(encrypter: Encrypter = new Encrypter(KEY)) {
  const root = new Container()
  root.instance(ConfigRepository, new Repository({ app: { url: 'https://example.test' } }))
  root.instance(EncrypterToken, encrypter)
  const router = new BaseRouter(root)
  const url = new BaseUrlGenerator(router, root)
  router.get('/verify-email/{id}/{hash}', () => 'x').name('verification.verify')
  router.get('/unsubscribe/{user}', () => 'x').name('unsubscribe')
  return { root, router, url }
}

/** Checks a URL the way the `signed` middleware does: inside a request scope for that URL. */
function valid(root: Container, url: BaseUrlGenerator, href: string, absolute = true): boolean {
  const scope = root.createScope()
  const request = fakeRequest('GET', href)
  scope.instance(HttpRequest, request)
  return scope.run(() => url.hasValidSignature(request, absolute))
}

describe('signedRoute() and temporarySignedRoute()', () => {
  test('add a 64-character hex signature after the sorted parameters', () => {
    const { url } = setup()
    const signed = url.signedRoute('unsubscribe', { user: 7, z: 'last', a: 'first' })
    expect(signed).toMatch(/^https:\/\/example\.test\/unsubscribe\/7\?a=first&z=last&signature=[0-9a-f]{64}$/)
  })

  test('temporarySignedRoute adds expires (unix seconds) from a Date or from seconds from now', () => {
    const { url } = setup()
    const at = new Date(Date.UTC(2030, 0, 1))
    expect(url.temporarySignedRoute('verification.verify', at, { id: 1, hash: 'abc' })).toContain(`?expires=${at.getTime() / 1000}&signature=`)
    const inAnHour = Number(new URL(url.temporarySignedRoute('verification.verify', 3600, { id: 1, hash: 'abc' })).searchParams.get('expires'))
    expect(Math.abs(inAnHour - (Math.floor(Date.now() / 1000) + 3600))).toBeLessThanOrEqual(1)
  })

  test('positional parameters fill the route parameters in URI order', () => {
    const { url } = setup()
    expect(url.signedRoute('verification.verify', [5, 'h'])).toMatch(/\/verify-email\/5\/h\?signature=/)
  })

  test('signature and expires are reserved parameter names', () => {
    const { url } = setup()
    expect(() => url.signedRoute('unsubscribe', { user: 1, signature: 'x' })).toThrow(RoutingError)
    expect(() => url.temporarySignedRoute('unsubscribe', 60, { user: 1, expires: 1 })).toThrow('reserved')
  })

  test('the absolute URL uses the request origin inside a request', () => {
    const { root, url } = setup()
    const scope = root.createScope()
    scope.instance(HttpRequest, fakeRequest('GET', 'http://127.0.0.1:8500/register'))
    expect(scope.run(() => url.signedRoute('unsubscribe', { user: 1 }))).toMatch(/^http:\/\/127\.0\.0\.1:8500\/unsubscribe\/1\?signature=/)
  })

  test('signing needs the Encrypter (APP_KEY)', () => {
    const root = new Container()
    const router = new BaseRouter(root)
    router.get('/u/{user}', () => 'x').name('u')
    expect(() => new BaseUrlGenerator(router, root).signedRoute('u', { user: 1 })).toThrow(/APP_KEY/)
  })
})

describe('hasValidSignature()', () => {
  test('accepts the URL as generated', () => {
    const { root, url } = setup()
    expect(valid(root, url, url.temporarySignedRoute('verification.verify', 60, { id: 1, hash: 'abc' }))).toBe(true)
  })

  test('rejects a URL whose path, query or signature was edited', () => {
    const { root, url } = setup()
    const signed = url.temporarySignedRoute('verification.verify', 60, { id: 1, hash: 'abc' })
    const expires = new URL(signed).searchParams.get('expires')!
    expect(valid(root, url, signed.replace('/verify-email/1/', '/verify-email/2/'))).toBe(false)
    expect(valid(root, url, signed.replace(`expires=${expires}`, `expires=${Number(expires) + 600}`))).toBe(false)
    expect(valid(root, url, signed.replace(`?expires=${expires}&`, '?'))).toBe(false)
    expect(valid(root, url, `${signed}&admin=1`)).toBe(false)
    expect(valid(root, url, signed.replace(/signature=(.)/, (_, c: string) => `signature=${c === '0' ? '1' : '0'}`))).toBe(false)
    expect(valid(root, url, signed.replace(/&signature=.*$/, ''))).toBe(false)
  })

  test('rejects an expired URL even though its signature is correct', () => {
    const { root, url } = setup()
    expect(valid(root, url, url.temporarySignedRoute('verification.verify', new Date(Date.now() - 1000), { id: 1, hash: 'abc' }))).toBe(false)
  })

  test('rejects a URL signed with another key, and accepts one signed with a previous key', () => {
    const old = randomBytes(32)
    const signedWithOld = setup(new Encrypter(old)).url.signedRoute('unsubscribe', { user: 1 })
    const plain = setup()
    expect(valid(plain.root, plain.url, signedWithOld)).toBe(false)
    const rotated = setup(new Encrypter(KEY).previousKeys([old]))
    expect(valid(rotated.root, rotated.url, signedWithOld)).toBe(true)
  })

  test('relative signatures sign the path only, so another host still validates', () => {
    const { root, url } = setup()
    const relative = url.signedRoute('unsubscribe', { user: 1 }, undefined, false)
    expect(relative).toMatch(/^\/unsubscribe\/1\?signature=/)
    expect(valid(root, url, `http://other.host:9000${relative}`, false)).toBe(true)
    expect(valid(root, url, `http://other.host:9000${url.signedRoute('unsubscribe', { user: 1 })}`.replace('https://example.test', ''), true)).toBe(false)
  })
})

describe('the signed middleware', () => {
  async function signedApp() {
    const { app, router } = await makeRouterApp()
    app.instance(ConfigRepository, new Repository({ app: { url: 'http://localhost' } }))
    app.instance(EncrypterToken, new Encrypter(KEY))
    app.instance(ExceptionHandler, recordingHandler())
    router.aliasMiddleware('signed', ValidateSignature)
    router.get('/verify/{id}', (id: string) => `verified ${id}`).name('verify').middleware('signed')
    router.get('/relative/{id}', (id: string) => `relative ${id}`).name('relative').middleware('signed:relative')
    const url = new BaseUrlGenerator(router, app)
    app.instance(UrlGenerator, url)
    return { app, router, url }
  }

  test('lets a valid signature through and answers 403 "Invalid signature." otherwise', async () => {
    const { app, router, url } = await signedApp()
    const signed = new URL(url.signedRoute('verify', { id: 3 }))
    const ok = await send(app, router, 'GET', `${signed.pathname}${signed.search}`)
    expect([ok.status, await ok.text()]).toEqual([200, 'verified 3'])
    const bad = await send(app, router, 'GET', `/verify/4${signed.search}`)
    expect([bad.status, await bad.json()]).toEqual([403, { message: 'Invalid signature.' }])
  })

  test('signed:relative checks the path-only signature', async () => {
    const { app, router, url } = await signedApp()
    const relative = url.signedRoute('relative', { id: 5 }, undefined, false)
    expect((await send(app, router, 'GET', relative)).status).toBe(200)
    expect((await send(app, router, 'GET', relative.replace('/5?', '/6?'))).status).toBe(403)
  })

  test('the error is an Http 403 that the handler renders with its message', () => {
    const error = new InvalidUrlSignatureError()
    expect([error.kind, error.status, error.message]).toEqual(['Http', 403, 'Invalid signature.'])
    const middleware: Middleware = new ValidateSignature()
    expect(typeof middleware.handle).toBe('function')
  })
})

/** As valid(), through the request the kernel builds: the WHATWG parser encodes ' in a query. */
function validAsServed(root: Container, url: BaseUrlGenerator, href: string): boolean {
  const scope = root.createScope()
  const request = new IncomingRequest(new Request(href))
  scope.instance(HttpRequest, request)
  return scope.run(() => url.hasValidSignature(request))
}

test("a query value with ' or !()* validates", () => {
  const { root, url } = setup()
  const signed = url.signedRoute('unsubscribe', { user: 1, email: "o'brien@example.com", q: 'a!b(c)*' })
  expect(signed).toMatch(/\/unsubscribe\/1\?email=o%27brien%40example\.com&q=a%21b%28c%29%2A&signature=[0-9a-f]{64}$/)
  expect(validAsServed(root, url, signed)).toBe(true)
})

// Guard (Review Focus 2).
test('a link signed before, with ( ) in a query value, still validates', () => {
  const { root, url } = setup()
  const old = 'https://example.test/unsubscribe/1?q=a(b)'
  expect(validAsServed(root, url, `${old}&signature=${createHmac('sha256', KEY).update(old).digest('hex')}`)).toBe(true)
})
