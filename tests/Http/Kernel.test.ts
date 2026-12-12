import { createHash } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  ConfigRepository,
  ExceptionHandler,
  HttpKernel,
  HttpRequest,
  MiddlewareCallbacks,
  Router,
  type Middleware,
  type MiddlewareConfigurator,
  type Next,
  type RequestSource,
} from '@orieljs/contracts'
import { Container, currentContainer, inject } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import {
  applyMiddlewareCallbacks,
  ConvertEmptyStringsToNull,
  HandleCors,
  PreventRequestsDuringMaintenance,
  IncomingRequest,
  Kernel,
  setClientAddress,
  TrimStrings,
  webSource,
  type MiddlewareConfiguration,
} from '@orieljs/http'
import { PipelineServiceProvider } from '@orieljs/pipeline'
import { HttpResponse } from '@orieljs/support'
import { BaseRouter, SetCacheHeaders } from '@orieljs/routing'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { recordingHandler } from '../Routing/support'

afterEach(() => {
  Container.setInstance(undefined)
  vi.restoreAllMocks()
})

const log: string[] = []
afterEach(() => void (log.length = 0))

class Outer implements Middleware {
  async handle(request: HttpRequest, next: Next) {
    log.push('outer:before')
    const response = await next(request)
    log.push(`outer:after:${response.status}`)
    return response
  }
  async terminate(request: HttpRequest, response: HttpResponse | Response) {
    log.push(`outer:terminate:${request.path()}:${response.status}`)
  }
}
class Inner implements Middleware {
  async handle(request: HttpRequest, next: Next) {
    log.push('inner')
    return next(request)
  }
}
class RouteLevel implements Middleware {
  async handle(request: HttpRequest, next: Next) {
    return next(request)
  }
  async terminate() {
    log.push(`route:terminate:${inject(HttpRequest).path()}`)
  }
}

async function setup(config: Record<string, unknown> = {}) {
  const app = new Application('/tmp/oriel-kernel')
  app.instance(ConfigRepository, new Repository(config))
  await app.register(PipelineServiceProvider)
  const router = new BaseRouter(app)
  app.instance(Router, router)
  const kernel = new Kernel(app)
  app.instance(HttpKernel, kernel)
  return { app, router, kernel }
}

const post = (url: string, body: unknown) =>
  new Request(`http://localhost${url}`, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } })

describe('handling a request', () => {
  test('the request is an IncomingRequest bound in the scope and loaded before any middleware', async () => {
    const { app, router } = await setup()
    router.post('/echo', () => {
      const request = inject(HttpRequest)
      return { isIncoming: request instanceof IncomingRequest, name: request.input('name') }
    })
    const response = await app.handle(post('/echo', { name: 'Ann' }))
    expect(await response.json()).toEqual({ isIncoming: true, name: 'Ann' })
  })

  test('the default global middleware trim strings (not passwords) and turn empty strings into null', async () => {
    const { app, router, kernel } = await setup()
    expect(kernel.getGlobalMiddleware()).toEqual([HandleCors, PreventRequestsDuringMaintenance, TrimStrings, ConvertEmptyStringsToNull])
    router.post('/form', () => inject(HttpRequest).all())
    const response = await app.handle(post('/form?q=%20hi%20', { name: '  Ann\u200B ', password: ' secret ', bio: '', tags: [' a ', ''] }))
    expect(await response.json()).toEqual({ q: 'hi', name: 'Ann', password: ' secret ', bio: null, tags: ['a', null] })
  })

  test('_method spoofing reaches the router', async () => {
    const { app, router } = await setup()
    router.put('/posts/{post}', (id: string) => `updated ${id}`)
    const response = await app.handle(
      new Request('http://localhost/posts/4', {
        method: 'POST',
        body: '_method=PUT',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
      }),
    )
    expect(await response.text()).toBe('updated 4')
  })

  test('global middleware run in order around the router; append/prepend skip duplicates', async () => {
    const { app, router, kernel } = await setup()
    kernel.setGlobalMiddleware([Inner]).prependMiddleware(Outer).appendMiddleware(Inner)
    expect(kernel.getGlobalMiddleware()).toEqual([Outer, Inner])
    expect(kernel.hasMiddleware(Outer)).toBe(true)
    router.get('/', () => 'home')
    await app.handle(new Request('http://localhost/'))
    expect(log).toEqual(['outer:before', 'inner', 'outer:after:200'])
  })

  test('concurrent requests each see their own request and parameters', async () => {
    const { app, router } = await setup()
    router.get('/wait/{ms}', async (ms: string) => {
      await sleep(Number(ms))
      return `${ms}:${inject(HttpRequest).path()}`
    })
    const [slow, fast] = await Promise.all([
      app.handle(new Request('http://localhost/wait/25')),
      app.handle(new Request('http://localhost/wait/0')),
    ])
    expect([await slow.text(), await fast.text()]).toEqual(['25:wait/25', '0:wait/0'])
  })

  test('HEAD responses keep the status and headers but drop the body', async () => {
    const { app, router } = await setup()
    router.get('/page', () => new Response('body', { headers: { 'x-page': '1' } }))
    const response = await app.handle(new Request('http://localhost/page', { method: 'HEAD' }))
    expect([response.status, response.headers.get('x-page'), await response.text()]).toEqual([200, '1', ''])
  })

  test('HEAD responses cancel the dropped body so streams such as open files are released', async () => {
    const { app, router } = await setup()
    const cancelled = vi.fn()
    router.get('/file', () => new Response(new ReadableStream({ pull: () => undefined, cancel: cancelled })))
    const response = await app.handle(new Request('http://localhost/file', { method: 'HEAD' }))
    expect(response.body).toBeNull()
    expect(cancelled).toHaveBeenCalledOnce()
  })

  test('calling handle() outside a request scope opens one', async () => {
    const { app, router, kernel } = await setup()
    router.get('/x', () => inject(HttpRequest).path())
    expect(await (await app.run(() => kernel.handle(new Request('http://localhost/x')))).text()).toBe('x')
    expect(app.bound(HttpRequest)).toBe(false)
  })

  test('trusted proxies come from config http.trusted_proxies', async () => {
    const { app, router } = await setup({ http: { trusted_proxies: '10.0.0.0/8' } })
    router.get('/ip', () => inject(HttpRequest).ip() ?? 'none')
    const raw = new Request('http://localhost/ip', { headers: { 'x-forwarded-for': '203.0.113.5' } })
    setClientAddress(raw, '10.0.0.9')
    expect(await (await app.handle(raw)).text()).toBe('203.0.113.5')
  })
})

describe('errors', () => {
  test('a 404 from the router is rendered at the innermost stage; outer middleware see the response; reported once', async () => {
    const { app, kernel } = await setup()
    const handler = recordingHandler()
    app.instance(ExceptionHandler, handler)
    kernel.setGlobalMiddleware([Outer])
    const response = await app.handle(new Request('http://localhost/missing'))
    expect(response.status).toBe(404)
    expect(log).toEqual(['outer:before', 'outer:after:404'])
    expect(handler.reported).toHaveLength(1)
  })

  test('an error thrown by a controller renders inside the route stage, once', async () => {
    const { app, router, kernel } = await setup()
    const handler = recordingHandler()
    app.instance(ExceptionHandler, handler)
    kernel.setGlobalMiddleware([Outer])
    router.get('/boom', () => { throw Object.assign(new Error('bad'), { status: 418 }) })
    expect((await app.handle(new Request('http://localhost/boom'))).status).toBe(418)
    expect(log).toEqual(['outer:before', 'outer:after:418'])
    expect(handler.reported).toHaveLength(1)
  })

  test('without an ExceptionHandler, errors become a plain 500 and are logged to the console', async () => {
    const { app, router } = await setup()
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    router.get('/boom', () => { throw new Error('bad') })
    const response = await app.handle(new Request('http://localhost/boom'))
    expect([response.status, await response.text()]).toEqual([500, 'Server Error'])
    expect(logged).toHaveBeenCalledOnce()
  })

  test('an error while building the request goes through the ExceptionHandler', async () => {
    const { app } = await setup()
    const handler = recordingHandler()
    app.instance(ExceptionHandler, handler)
    app.instance(ConfigRepository, new Repository({ http: { get trusted_proxies(): string { throw new Error('bad config') } } }))
    const response = await app.handle(new Request('http://localhost/x'))
    expect([response.status, await response.json()]).toEqual([500, { message: 'bad config' }])
    expect(handler.reported).toHaveLength(1)
  })

  test('a handler that fails while rendering still gives a plain 500', async () => {
    const { app, router } = await setup()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    app.instance(ExceptionHandler, {
      report: async () => undefined,
      shouldReport: () => true,
      render: async () => { throw new Error('render failed') },
    })
    router.get('/boom', () => { throw new Error('bad') })
    expect((await app.handle(new Request('http://localhost/boom'))).status).toBe(500)
  })
})

describe('terminate()', () => {
  test('runs global and route middleware terminate() in the request scope, then the app terminating callbacks', async () => {
    const { app, router, kernel } = await setup()
    kernel.setGlobalMiddleware([Outer])
    router.get('/done', () => 'ok').middleware(RouteLevel)
    app.terminating(() => void log.push('app:terminating'))
    const raw = new Request('http://localhost/done')
    const response = await app.handle(raw)
    log.length = 0
    await kernel.terminate(raw, response)
    expect(log).toEqual(['outer:terminate:done:200', 'route:terminate:done', 'app:terminating'])
    log.length = 0
    await kernel.terminate(raw, response)
    expect(log).toEqual(['app:terminating'])
  })
})

describe('terminate() scope', () => {
  test('terminate() runs the app terminating callbacks inside the request scope', async () => {
    const { app, router, kernel } = await setup()
    router.get('/scoped', () => 'ok')
    const seen: unknown[] = []
    app.terminating(() => void seen.push(currentContainer()))
    const raw = new Request('http://localhost/scoped')
    const response = await app.handle(raw)
    seen.length = 0
    await kernel.terminate(raw, response)
    expect(seen).toHaveLength(1)
    expect(seen[0]).toBeDefined()
    expect(seen[0]).not.toBe(app)
  })
})

describe('withMiddleware() callbacks', () => {
  test('the configurator edits global middleware, groups, aliases and the csrf/guest config', async () => {
    const { app, router, kernel } = await setup({ http: { csrf_except: ['stripe/*'] } })
    router.middlewareGroup('web', [Inner, 'session'])
    const redirect = () => '/signin'
    app.instance(MiddlewareCallbacks, [
      (m: unknown) =>
        (m as MiddlewareConfigurator)
          .append(Outer)
          .prepend(Inner)
          .web({ prepend: [Outer], remove: [Inner], append: [RouteLevel] })
          .api({ append: [Inner] })
          .alias({ route: RouteLevel })
          .group('custom', ['route', Inner])
          .validateCsrfTokens({ except: ['webhooks/*'] })
          .redirectGuestsTo(redirect),
      (m: unknown) => (m as MiddlewareConfiguration).redirectUsersTo('/dashboard'),
    ])
    applyMiddlewareCallbacks(app, kernel)
    expect(kernel.getGlobalMiddleware()).toEqual([Inner, HandleCors, PreventRequestsDuringMaintenance, TrimStrings, ConvertEmptyStringsToNull, Outer])
    expect(router.getMiddlewareGroups()).toEqual({ web: [Outer, 'session', RouteLevel], api: [Inner], custom: ['route', Inner] })
    expect(router.getMiddleware()).toEqual({ route: RouteLevel })
    const config = app.make(ConfigRepository)
    expect(config.get('http.csrf_except')).toEqual(['stripe/*', 'webhooks/*'])
    expect(config.get('http.redirect_guests_to')).toBe(redirect)
    expect(config.get('http.redirect_users_to')).toBe('/dashboard')
  })

  async function withCallbacks(...callbacks: Array<(m: MiddlewareConfigurator) => unknown>) {
    const made = await setup()
    made.router.post('/form', () => inject(HttpRequest).all())
    made.router.post('/webhooks/stripe', () => inject(HttpRequest).all())
    made.app.instance(MiddlewareCallbacks, callbacks.map((callback) => (m: unknown) => void callback(m as MiddlewareConfigurator)))
    applyMiddlewareCallbacks(made.app, made.kernel)
    return made
  }
  const sent = { name: ' Ann ', token: ' abc ', bio: '', nested: { code: ' 12 ' } }
  const field = async (response: HttpResponse | Response, name: string) => ((await response.json()) as Record<string, unknown>)[name]

  test('trimStrings({ except }) leaves the listed fields as sent, and a callback leaves the whole request', async () => {
    const { app } = await withCallbacks((m) =>
      m.trimStrings({ except: ['token', 'nested.code', (request) => request.path() === 'webhooks/stripe'] }),
    )
    expect(await (await app.handle(post('/form', sent))).json()).toEqual({ name: 'Ann', token: ' abc ', bio: null, nested: { code: ' 12 ' } })
    expect(await (await app.handle(post('/webhooks/stripe', sent))).json()).toEqual({ ...sent, bio: null })
  })

  test('convertEmptyStringsToNull({ except }) leaves the requests its callbacks pick', async () => {
    const { app } = await withCallbacks((m) =>
      m.convertEmptyStringsToNull({ except: [(request) => request.path() === 'webhooks/stripe'] }),
    )
    expect(await field(await app.handle(post('/form', sent)), 'bio')).toBeNull()
    expect(await field(await app.handle(post('/webhooks/stripe', sent)), 'bio')).toBe('')
  })

  test('skipWhen() applies to every app until flushState()', async () => {
    TrimStrings.skipWhen((request) => request.input('raw') === true)
    ConvertEmptyStringsToNull.skipWhen((request) => request.input('raw') === true)
    try {
      for (const _ of [1, 2]) {
        const { app } = await withCallbacks()
        expect(await (await app.handle(post('/form', { raw: true, name: ' Ann ', bio: '' }))).json()).toEqual({ raw: true, name: ' Ann ', bio: '' })
      }
    } finally {
      TrimStrings.flushState()
      ConvertEmptyStringsToNull.flushState()
    }
    const { app } = await withCallbacks()
    expect(await (await app.handle(post('/form', { raw: true, name: ' Ann ', bio: '' }))).json()).toEqual({ raw: true, name: 'Ann', bio: null })
  })

  test("remove(TrimStrings) keeps every input as sent; removing a class that isn't there is nothing", async () => {
    const { app, kernel } = await withCallbacks((m) => m.remove(TrimStrings, Outer))
    expect(kernel.getGlobalMiddleware()).toEqual([HandleCors, PreventRequestsDuringMaintenance, ConvertEmptyStringsToNull])
    expect(await (await app.handle(post('/form', sent))).json()).toEqual({ ...sent, bio: null })
  })

  test("two apps made one after the other don't share trimStrings() exceptions", async () => {
    await withCallbacks((m) => m.trimStrings({ except: ['token'] }))
    const { app } = await withCallbacks()
    expect(await field(await app.handle(post('/form', sent)), 'token')).toBe('abc')
  })

  test('does nothing without callbacks', async () => {
    const { app, kernel } = await setup()
    applyMiddlewareCallbacks(app, kernel)
    expect(kernel.getGlobalMiddleware()).toEqual([HandleCors, PreventRequestsDuringMaintenance, TrimStrings, ConvertEmptyStringsToNull])
  })
})

describe('cache.headers and cookies added on the way out', () => {
  const md5 = (body: string) => `"${createHash('md5').update(body).digest('hex')}"`
  const withCookie = (name: string, cacheControl?: string) =>
    class implements Middleware {
      async handle(request: HttpRequest, next: Next) {
        const response = await next(request)
        if (cacheControl !== undefined) response.headers.set('cache-control', cacheControl)
        response.headers.append('set-cookie', `${name}; Path=/; HttpOnly`)
        return response
      }
    }
  async function cached() {
    const context = await setup()
    context.router.aliasMiddleware('cache.headers', SetCacheHeaders)
    context.router.aliasMiddleware('private.cookie', withCookie('pref=dark', 'private, no-cache'))
    context.router.middlewareGroup('web', [withCookie('oriel_session=abc')])
    context.router.get('/pricing', () => 'pricing').middleware(['web', 'cache.headers:public;max_age=3600;etag'])
    context.router.get('/docs', () => 'docs').middleware('cache.headers:public;max_age=3600;etag')
    context.router.get('/mine', () => 'mine').middleware(['private.cookie', 'cache.headers:public;max_age=60'])
    return context
  }

  test('a web route whose session cookie is added after cache.headers gets neither Cache-Control nor ETag', async () => {
    const { app } = await cached()
    const response = await app.handle(new Request('http://localhost/pricing'))
    expect([response.status, response.headers.get('cache-control'), response.headers.get('etag')]).toEqual([200, null, null])
    expect(response.headers.get('set-cookie')).toBe('oriel_session=abc; Path=/; HttpOnly')
    expect(await response.text()).toBe('pricing')
  })

  test('a matching If-None-Match there gets the full page, not a 304', async () => {
    const { app } = await cached()
    const response = await app.handle(new Request('http://localhost/pricing', { headers: { 'if-none-match': md5('pricing') } }))
    expect([response.status, await response.text(), response.headers.get('etag')]).toEqual([200, 'pricing', null])
    expect(response.headers.get('set-cookie')).toContain('oriel_session=abc')
  })

  test('a route that sets no cookie keeps both; a global middleware adding one takes them back', async () => {
    const { app, kernel } = await cached()
    const plain = await app.handle(new Request('http://localhost/docs'))
    expect([plain.headers.get('cache-control'), plain.headers.get('etag')]).toEqual(['public, max-age=3600', md5('docs')])
    kernel.appendMiddleware(withCookie('global=1'))
    const cookied = await app.handle(new Request('http://localhost/docs'))
    expect([cookied.headers.get('cache-control'), cookied.headers.get('etag')]).toEqual([null, null])
  })

  // Guard (Review Focus 1): passes before and after.
  test("a Cache-Control an outer middleware writes after cache.headers is that middleware's, and stays", async () => {
    const { app } = await cached()
    expect((await app.handle(new Request('http://localhost/mine'))).headers.get('cache-control')).toBe('private, no-cache')
  })
})

describe('HttpResponse through the kernel', () => {
  test('handleSource() answers an HttpResponse, and a web Response a middleware returns is passed on as one', async () => {
    const seen: string[] = []
    class Watches implements Middleware {
      async handle(request: HttpRequest, next: Next) {
        const inner = await next(request)
        seen.push(inner instanceof HttpResponse ? 'HttpResponse' : 'other')
        return inner
      }
    }
    class AnswersWeb implements Middleware {
      async handle(request: HttpRequest, next: Next) {
        await next(request)
        return new Response('replaced', { status: 202, headers: { 'x-web': '1' } })
      }
    }
    const { app, router, kernel } = await setup()
    kernel.setGlobalMiddleware([Watches, AnswersWeb])
    router.get('/x', () => 'original')
    const response = await app.handleSource(webSource(new Request('http://localhost/x')))
    expect(response).toBeInstanceOf(HttpResponse)
    expect([response.status, response.headers.get('x-web'), await response.text()]).toEqual([202, '1', 'replaced'])
    expect(seen).toEqual(['HttpResponse'])
  })

  test('an action returning a web Response keeps its status, headers and body, through handle() and handleSource()', async () => {
    const { app, router } = await setup()
    router.get('/raw', () => new Response('raw body', { status: 201, headers: { 'x-a': '1' } }))
    const web = await app.handle(new Request('http://localhost/raw'))
    expect(web).toBeInstanceOf(Response)
    expect([web.status, web.headers.get('x-a'), await web.text()]).toEqual([201, '1', 'raw body'])
    const own = await app.handleSource(webSource(new Request('http://localhost/raw')))
    expect([own.status, own.headers.get('x-a'), await own.text()]).toEqual([201, '1', 'raw body'])
  })

  test('a string action answers text/html as before, and a HEAD drops its body', async () => {
    const { app, router } = await setup()
    router.get('/page', () => '<p>hi</p>')
    const get = await app.handleSource(webSource(new Request('http://localhost/page')))
    expect([get.status, get.headers.get('content-type'), await get.text()]).toEqual([200, 'text/html; charset=utf-8', '<p>hi</p>'])
    const head = await app.handleSource(webSource(new Request('http://localhost/page', { method: 'HEAD' })))
    expect([head.status, head.headers.get('content-type'), head.content]).toEqual([200, 'text/html; charset=utf-8', null])
  })
})

describe('no web Request is made for a request served from a source', () => {
  /** A source that refuses to become a web Request: the Node server's, with nothing asking for raw. */
  const refusing = (method: string, target: string): RequestSource => ({
    scheme: 'http',
    method,
    target,
    host: 'localhost',
    header: () => null,
    headers: () => [],
    body: () => null,
    signal: () => new AbortController().signal,
    clientAddress: () => '127.0.0.1',
    toWeb: () => {
      throw new Error('a web Request was made')
    },
  })

  test('a route is found and answered', async () => {
    const { app, router } = await setup()
    router.get('/posts/{id}/', () => 'post')
    const response = await app.handleSource(refusing('GET', '/posts/7/?x=1'))
    expect([response.status, await response.text()]).toEqual([200, 'post'])
  })
})
