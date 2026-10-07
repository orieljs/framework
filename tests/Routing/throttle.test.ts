import { HttpRequest, RateLimiter as RateLimiterToken } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { CacheRateLimiter, MemoryStore, Repository } from '@orieljs/cache'
import { ThrottleRequests, ThrottleRequestsError, type BaseRouter } from '@orieljs/routing'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ExceptionHandler, fakeRequest, makeRouterApp, recordingHandler } from './support'

afterEach(() => {
  vi.useRealTimers()
  Container.setInstance(undefined)
})

async function throttledApp() {
  const { app, router } = await makeRouterApp()
  const store = new Repository(new MemoryStore())
  app.instance(ExceptionHandler, recordingHandler())
  app.instance(RateLimiterToken, new CacheRateLimiter(() => store))
  router.aliasMiddleware('throttle', ThrottleRequests)
  router.post('/login', () => 'ok').middleware('throttle:3,1')
  router.post('/other', () => 'other').middleware('throttle:3,1')
  router.post('/prefixed', () => 'prefixed').middleware('throttle:3,1,uploads')
  router.get('/named', () => 'named').middleware('throttle:api')
  router.get('/zero-minutes', () => 'zero').middleware('throttle:5,0')
  router.get('/redirect', () => Response.redirect('http://localhost/next', 302)).middleware('throttle:5,1')
  return { app, router }
}

/** Dispatches like the kernel, from a client IP and optionally a signed-in user (what the auth middleware sets). */
function send(app: Container, router: BaseRouter, method: string, path: string, ip = '127.0.0.1', userId?: number): Promise<Response> {
  const scope = app.createScope()
  const request = Object.assign(fakeRequest(method, `http://localhost${path}`), {
    ip: () => ip,
    user: () => (userId === undefined ? undefined : { getAuthIdentifier: () => userId }),
  })
  scope.instance(HttpRequest, request)
  return scope.run(() => router.dispatch(request))
}

describe('throttle:<max>,<minutes>', () => {
  test('lets max requests through with X-RateLimit headers, then answers 429 with Retry-After', async () => {
    vi.useFakeTimers({ now: new Date('2030-01-01T00:00:00Z'), toFake: ['Date'] })
    const { app, router } = await throttledApp()
    const remaining: Array<string | null> = []
    for (let i = 0; i < 3; i++) {
      const response = await send(app, router, 'POST', '/login')
      expect(response.status).toBe(200)
      expect(response.headers.get('X-RateLimit-Limit')).toBe('3')
      remaining.push(response.headers.get('X-RateLimit-Remaining'))
    }
    expect(remaining).toEqual(['2', '1', '0'])
    const limited = await send(app, router, 'POST', '/login')
    expect(limited.status).toBe(429)
    expect(await limited.json()).toEqual({ message: 'Too Many Attempts.' })
    expect(limited.headers.get('Retry-After')).toBe('60')
    expect(limited.headers.get('X-RateLimit-Remaining')).toBe('0')
    expect(limited.headers.get('X-RateLimit-Reset')).toBe(String(Date.UTC(2030, 0, 1) / 1000 + 60))
  })

  test('the bucket is per client (the IP for guests), shared by the routes with the same limit', async () => {
    const { app, router } = await throttledApp()
    for (let i = 0; i < 3; i++) await send(app, router, 'POST', '/login', '10.0.0.1')
    expect((await send(app, router, 'POST', '/other', '10.0.0.1')).status).toBe(429)
    expect((await send(app, router, 'POST', '/login', '10.0.0.2')).status).toBe(200)
    expect((await send(app, router, 'POST', '/prefixed', '10.0.0.1')).status).toBe(200) // its own prefix
  })

  test('a signed-in user is keyed by their id, whatever their IP', async () => {
    const { app, router } = await throttledApp()
    for (let i = 0; i < 3; i++) await send(app, router, 'POST', '/login', `10.0.1.${i}`, 42)
    expect((await send(app, router, 'POST', '/login', '10.0.2.1', 42)).status).toBe(429)
    expect((await send(app, router, 'POST', '/login', '10.0.2.1', 43)).status).toBe(200)
  })

  test('the window resets after the decay', async () => {
    vi.useFakeTimers({ now: new Date('2030-01-01T00:00:00Z'), toFake: ['Date'] })
    const { app, router } = await throttledApp()
    for (let i = 0; i < 3; i++) await send(app, router, 'POST', '/login')
    expect((await send(app, router, 'POST', '/login')).status).toBe(429)
    vi.setSystemTime(new Date('2030-01-01T00:01:01Z'))
    expect((await send(app, router, 'POST', '/login')).status).toBe(200)
  })

  test('headers are added to immutable responses too (Response.redirect)', async () => {
    const { app, router } = await throttledApp()
    const response = await send(app, router, 'GET', '/redirect')
    expect([response.status, response.headers.get('Location'), response.headers.get('X-RateLimit-Remaining')]).toEqual([302, 'http://localhost/next', '4'])
  })

  test('parameters that are not numbers fail closed instead of switching throttling off', async () => {
    const { app, router } = await throttledApp()
    const named = await send(app, router, 'GET', '/named')
    expect([named.status, named.headers.get('X-RateLimit-Limit')]).toEqual([500, null])
    expect(await named.json()).toEqual({
      message: 'Invalid throttle parameters "api,1": use throttle:<maxAttempts>,<decayMinutes>[,<prefix>] (named rate limiters are not supported).',
    })
    const zero = await send(app, router, 'GET', '/zero-minutes')
    expect(zero.status).toBe(500)
    expect(((await zero.json()) as { message: string }).message).toContain('Invalid throttle parameters "5,0"')
  })

  test('the error is an Http 429 carrying its headers', () => {
    const error = new ThrottleRequestsError({ 'Retry-After': '5' })
    expect([error.kind, error.status, error.message, error.headers]).toEqual(['Http', 429, 'Too Many Attempts.', { 'Retry-After': '5' }])
  })
})
