import type { HttpResponse } from '@orieljs/contracts'
import { createHash } from 'node:crypto'
import { HttpRequest, RateLimiter as RateLimiterToken } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { CacheRateLimiter, Limit, MemoryStore, Repository } from '@orieljs/cache'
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
function send(app: Container, router: BaseRouter, method: string, path: string, ip = '127.0.0.1', userId?: number): Promise<HttpResponse | Response> {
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
    expect(await named.json()).toEqual({ message: 'Rate limiter [api] is not defined.' })
    const zero = await send(app, router, 'GET', '/zero-minutes')
    expect(zero.status).toBe(500)
    expect(((await zero.json()) as { message: string }).message).toContain('Invalid throttle parameters "5,0"')
  })

  test('the error is an Http 429 carrying its headers', () => {
    const error = new ThrottleRequestsError({ 'Retry-After': '5' })
    expect([error.kind, error.status, error.message, error.headers]).toEqual(['Http', 429, 'Too Many Attempts.', { 'Retry-After': '5' }])
  })
})

describe('throttle:<name>', () => {
  async function limitedApp(define: (limiter: CacheRateLimiter) => void) {
    const { app, router } = await makeRouterApp()
    const store = new Repository(new MemoryStore())
    const limiter = new CacheRateLimiter(() => store)
    define(limiter)
    app.instance(ExceptionHandler, recordingHandler())
    app.instance(RateLimiterToken, limiter)
    router.aliasMiddleware('throttle', ThrottleRequests)
    router.post('/upload', () => 'uploaded').middleware('throttle:uploads')
    router.get('/a', () => 'a').middleware('throttle:a')
    router.get('/b', () => 'b').middleware('throttle:b')
    router.get('/old', () => 'old').middleware('throttle:2,1')
    return { app, router }
  }
  const statuses = async (calls: Array<() => Promise<HttpResponse | Response>>) => {
    const out: number[] = []
    for (const call of calls) out.push((await call()).status)
    return out
  }

  test('throttle:<name> limits each by() key', async () => {
    const { app, router } = await limitedApp((limiter) => limiter.for('uploads', (request) => Limit.perMinute(2).by(request.ip() ?? '')))
    const upload = (ip: string) => () => send(app, router, 'POST', '/upload', ip)
    expect(await statuses([upload('10.0.0.1'), upload('10.0.0.1'), upload('10.0.0.1'), upload('10.0.0.2')])).toEqual([200, 200, 429, 200])
    expect((await send(app, router, 'GET', '/old')).headers.get('X-RateLimit-Limit')).toBe('2')
  })

  test("several limits each count, the last one's headers win", async () => {
    const { app, router } = await limitedApp((limiter) =>
      limiter.for('uploads', (request) => [Limit.perMinute(5), Limit.perMinute(2).by(request.ip() ?? '')]),
    )
    const first = await send(app, router, 'POST', '/upload', '10.0.0.1')
    expect([first.headers.get('X-RateLimit-Limit'), first.headers.get('X-RateLimit-Remaining')]).toEqual(['2', '1'])
    const upload = (ip: string) => () => send(app, router, 'POST', '/upload', ip)
    expect(await statuses([upload('10.0.0.1'), upload('10.0.0.1'), upload('10.0.0.2'), upload('10.0.0.3'), upload('10.0.0.4')])).toEqual([
      200, 429, 200, 200, 429,
    ])
  })

  test('Limit.none() never limits', async () => {
    const { app, router } = await limitedApp((limiter) => limiter.for('uploads', async () => Limit.none()))
    for (let i = 0; i < 5; i++) {
      const response = await send(app, router, 'POST', '/upload')
      expect([response.status, response.headers.get('X-RateLimit-Limit')]).toEqual([200, null])
    }
  })

  test('a limit without by() is shared', async () => {
    const { app, router } = await limitedApp((limiter) => limiter.for('uploads', () => Limit.perMinute(1)))
    expect(await statuses([() => send(app, router, 'POST', '/upload', '10.0.0.1'), () => send(app, router, 'POST', '/upload', '10.0.0.2')])).toEqual([200, 429])
  })

  test('two limiters with one by() count apart', async () => {
    const { app, router } = await limitedApp((limiter) => {
      limiter.for('a', () => Limit.perMinute(1).by('same'))
      limiter.for('b', () => Limit.perMinute(1).by('same'))
    })
    expect(await statuses([() => send(app, router, 'GET', '/a'), () => send(app, router, 'GET', '/b'), () => send(app, router, 'GET', '/a')])).toEqual([200, 200, 429])
  })

  test('limiter() returns what for() defined', async () => {
    const callback = () => Limit.perHour(10)
    await limitedApp((limiter) => {
      limiter.for('reports', callback)
      expect(limiter.limiter('reports')).toBe(callback)
      expect(limiter.limiter('nope')).toBeUndefined()
      expect([Limit.perHour(10).decaySeconds, Limit.perDay(3, 2).decaySeconds, Limit.perSecond(5).decaySeconds, Limit.perMinutes(5, 100).maxAttempts]).toEqual([3600, 172800, 1, 100])
    })
  })
})

describe('counting first', () => {
  const sha1 = (value: string) => createHash('sha1').update(value).digest('hex')
  /** A store whose increment() yields before it counts, so requests sent at once all check before any counts. */
  class YieldingStore extends MemoryStore {
    override async increment(key: string, by: number): Promise<number> {
      await new Promise((resolve) => setImmediate(resolve))
      return super.increment(key, by)
    }
  }

  async function countingApp(store: Repository) {
    const { app, router } = await makeRouterApp()
    const limiter = new CacheRateLimiter(() => store)
    app.instance(ExceptionHandler, recordingHandler())
    app.instance(RateLimiterToken, limiter)
    router.aliasMiddleware('throttle', ThrottleRequests)
    return { app, router, limiter }
  }

  test('throttle:5,1 lets 5 of 20 requests sent at once through', async () => {
    const { app, router, limiter } = await countingApp(new Repository(new YieldingStore()))
    router.get('/burst', () => 'ok').middleware('throttle:5,1')
    const statuses = (await Promise.all(Array.from({ length: 20 }, () => send(app, router, 'GET', '/burst')))).map((response) => response.status)
    expect([statuses.filter((status) => status === 200).length, statuses.filter((status) => status === 429).length]).toEqual([5, 15])
    expect(await limiter.attempts(sha1('|127.0.0.1'))).toBe(5)
  })

  test('a named limit counts first too: of requests sent at once, only the limit gets through', async () => {
    const { app, router, limiter } = await countingApp(new Repository(new YieldingStore()))
    limiter.for('two', () => [Limit.perMinute(10).by('wide'), Limit.perMinute(2).by('narrow')])
    router.get('/two', () => 'two').middleware('throttle:two')
    const statuses = (await Promise.all(Array.from({ length: 6 }, () => send(app, router, 'GET', '/two')))).map((response) => response.status)
    expect(statuses.filter((status) => status === 200)).toHaveLength(2)
    expect(await limiter.attempts(sha1('twonarrow'))).toBe(2)
  })
})
