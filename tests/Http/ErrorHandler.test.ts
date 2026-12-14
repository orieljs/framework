import {
  ConfigRepository,
  ExceptionCallbacks,
  ExceptionHandler,
  HttpKernel,
  HttpRequest,
  LogManager,
  Redirector,
  Router,
  Session,
  UrlGenerator,
  ViewFactory,
  type ErrorKind,
  type ExceptionsConfigurator,
  type Middleware,
  type Next,
  type View,
} from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import {
  abort,
  applyExceptionCallbacks,
  ErrorHandler,
  HttpRedirector,
  HttpResponseException,
  Kernel,
  minimalPage,
  statusFor,
  statusText,
  summarizeValidation,
} from '@orieljs/http'
import { PipelineServiceProvider } from '@orieljs/pipeline'
import { BaseRouter, BaseUrlGenerator, RouteModelNotFoundError } from '@orieljs/routing'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { MemorySession } from './support'

afterEach(() => {
  Container.setInstance(undefined)
  vi.restoreAllMocks()
})

const oriel = (kind: ErrorKind, message = '', extra: Record<string, unknown> = {}) =>
  Object.assign(new Error(message), { kind, ...extra })

const JSON_HEADERS = { accept: 'application/json' }

async function setup(config: Record<string, unknown> = {}) {
  const app = new Application('/tmp/oriel-errors')
  app.instance(ConfigRepository, new Repository({ app: { url: 'http://app.test', debug: false }, ...config }))
  await app.register(PipelineServiceProvider)
  const router = new BaseRouter(app)
  app.instance(Router, router)
  app.instance(UrlGenerator, new BaseUrlGenerator(router, app))
  app.instance(Redirector, new HttpRedirector())
  app.instance(HttpKernel, new Kernel(app))
  const handler = new ErrorHandler(app)
  app.instance(ExceptionHandler, handler)
  const sessions: MemorySession[] = []
  app.scoped(Session, () => {
    const session = new MemorySession()
    sessions.push(session)
    return session
  })
  const get = (path: string, headers: Record<string, string> = {}) => app.handle(new Request(`http://app.test${path}`, { headers }))
  return { app, router, handler, sessions, get }
}

describe('status mapping', () => {
  test('statusFor() maps each kind of error to its status', () => {
    expect([
      statusFor(oriel('Http', '', { status: 418 })),
      statusFor(oriel('ModelNotFound')),
      statusFor(oriel('Authorization')),
      statusFor(oriel('TokenMismatch')),
      statusFor(oriel('Authentication')),
      statusFor(oriel('Validation')),
      statusFor(oriel('Server')),
      statusFor(new Error('x')),
      statusFor('a string'),
    ]).toEqual([418, 404, 403, 419, 401, 422, 500, 500, 500])
  })

  test('Server and plain errors are reported and hidden unless app.debug; Http errors never, at any status', async () => {
    const { router, handler, get } = await setup()
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(handler.shouldReport(oriel('Server', 'Disk [x] is not defined.'))).toBe(true)
    expect(handler.shouldReport(oriel('Http', 'Down', { status: 503 }))).toBe(false)
    router.get('/server', () => { throw oriel('Server', 'Disk [x] is not defined.', { status: 500 }) })
    router.get('/plain', () => { throw new Error('secret') })
    router.get('/unavailable', () => abort(503, 'Down for maintenance'))
    for (const path of ['/server', '/plain']) {
      const response = await get(path, JSON_HEADERS)
      expect([response.status, await response.json()]).toEqual([500, { message: 'Server Error' }])
    }
    expect(await (await get('/plain')).text()).not.toContain('secret')
    const unavailable = await get('/unavailable', JSON_HEADERS)
    expect([unavailable.status, await unavailable.json()]).toEqual([503, { message: 'Down for maintenance' }])
    expect(consoleError).toHaveBeenCalledTimes(3)

    const debug = await setup({ app: { debug: true } })
    debug.router.get('/server', () => { throw oriel('Server', 'Disk [x] is not defined.') })
    const shown = (await (await debug.get('/server', JSON_HEADERS)).json()) as Record<string, unknown>
    expect(shown.message).toBe('Disk [x] is not defined.')
  })


  test('JSON bodies: the message for HTTP-like kinds (status text when empty), "Server Error" otherwise', async () => {
    const { router, get } = await setup()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    router.get('/abort', () => abort(404))
    router.get('/forbidden', () => abort(403, 'Nope', { 'x-reason': 'policy' }))
    router.get('/model', () => { throw new RouteModelNotFoundError('Post', 9) })
    router.get('/csrf', () => { throw oriel('TokenMismatch', 'CSRF token mismatch.') })
    router.get('/crash', () => { throw new Error('secret details') })
    const body = async (path: string) => {
      const response = await get(path, JSON_HEADERS)
      return [response.status, await response.json()]
    }
    expect(await body('/abort')).toEqual([404, { message: 'Not Found' }])
    expect(await body('/model')).toEqual([404, { message: 'No query results for model [Post] 9' }])
    expect(await body('/csrf')).toEqual([419, { message: 'CSRF token mismatch.' }])
    expect(await body('/crash')).toEqual([500, { message: 'Server Error' }])
    const forbidden = await get('/forbidden', JSON_HEADERS)
    expect([forbidden.status, forbidden.headers.get('x-reason'), await forbidden.json()]).toEqual([403, 'policy', { message: 'Nope' }])
    router.post('/only-post', () => 'x')
    const notAllowed = await get('/only-post', JSON_HEADERS)
    expect([notAllowed.status, notAllowed.headers.get('allow')]).toEqual([405, 'POST'])
  })

  test('debug JSON adds the exception class and trace for non-HTTP errors only', async () => {
    const { router, get } = await setup({ app: { debug: true } })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    router.get('/crash', () => { throw new TypeError('bad thing') })
    router.get('/abort', () => abort(404))
    const crash = (await (await get('/crash', JSON_HEADERS)).json()) as Record<string, unknown>
    expect([crash.message, crash.exception]).toEqual(['bad thing', 'TypeError'])
    expect(Array.isArray(crash.trace)).toBe(true)
    expect(await (await get('/abort', JSON_HEADERS)).json()).toEqual({ message: 'Not Found' })
  })
})

describe('validation errors', () => {
  const errors = { title: ['The title field is required.'], body: ['The body field is required.', 'Too short.'] }
  const failure = () => oriel('Validation', 'The given data was invalid.', { errors, errorBag: 'default', status: 422 })

  test('summarizeValidation() reads like Laravel', () => {
    expect(summarizeValidation({ a: ['First.'] })).toBe('First.')
    expect(summarizeValidation({ a: ['First.'], b: ['Second.'] })).toBe('First. (and 1 more error)')
    expect(summarizeValidation(errors)).toBe('The title field is required. (and 2 more errors)')
  })

  test('JSON requests get 422 with the message and errors', async () => {
    const { router, get } = await setup()
    router.get('/v', () => { throw failure() })
    const response = await get('/v', JSON_HEADERS)
    expect([response.status, await response.json()]).toEqual([
      422,
      { message: 'The title field is required. (and 2 more errors)', errors },
    ])
  })

  test('HTML forms are redirected back with errors and old input (never passwords), before the session is saved', async () => {
    const { router, sessions, app } = await setup()
    let savedErrors: unknown
    class SavesSession implements Middleware {
      async handle(request: HttpRequest, next: Next) {
        const response = await next(request)
        savedErrors = (request.session() as MemorySession).data.errors
        return response
      }
    }
    router.post('/posts', () => { throw failure() }).middleware(SavesSession)
    const response = await app.handle(
      new Request('http://app.test/posts', {
        method: 'POST',
        body: 'title=&password=secret&password_confirmation=secret&tag=x',
        headers: { 'content-type': 'application/x-www-form-urlencoded', referer: 'http://app.test/posts/create' },
      }),
    )
    expect([response.status, response.headers.get('location')]).toEqual([302, 'http://app.test/posts/create'])
    expect(savedErrors).toEqual({ default: errors })
    expect(sessions[0]!.data._old_input).toEqual({ title: null, tag: 'x' })
  })

  test('a redirectTo on the error wins over back()', async () => {
    const { router, get } = await setup()
    router.get('/v', () => { throw Object.assign(failure(), { redirectTo: '/elsewhere' }) })
    expect((await get('/v')).headers.get('location')).toBe('http://app.test/elsewhere')
  })
})

describe('authentication errors', () => {
  test('JSON gets 401 Unauthenticated.', async () => {
    const { router, get } = await setup()
    router.get('/me', () => { throw oriel('Authentication', '', { guards: [] }) })
    const response = await get('/me', JSON_HEADERS)
    expect([response.status, await response.json()]).toEqual([401, { message: 'Unauthenticated.' }])
  })

  test('HTML redirects: error.redirectTo, then http.redirect_guests_to, then route("login"), then /login; the intended URL is kept', async () => {
    const guest = () => oriel('Authentication', 'Unauthenticated.', { guards: ['web'] })
    const first = await setup()
    first.router.get('/a', () => { throw Object.assign(guest(), { redirectTo: '/custom' }) })
    first.router.get('/b', () => { throw guest() })
    expect((await first.get('/a')).headers.get('location')).toBe('http://app.test/custom')
    expect((await first.get('/b')).headers.get('location')).toBe('http://app.test/login')
    expect(first.sessions.at(-1)!.data['url.intended']).toBe('/b')

    first.router.get('/sign-in', () => 'form').name('login')
    expect((await first.get('/b')).headers.get('location')).toBe('http://app.test/sign-in')

    const second = await setup({ http: { redirect_guests_to: (request: HttpRequest) => `/portal?from=${request.path()}` } })
    second.router.get('/c', () => { throw guest() })
    expect((await second.get('/c')).headers.get('location')).toBe('http://app.test/portal?from=c')
  })
})

describe('HTML pages', () => {
  function views(existing: string[]) {
    const rendered: Array<[string, Record<string, unknown> | undefined]> = []
    const factory = {
      make: (name: string, data?: Record<string, unknown>) =>
        ({ name, render: async () => (rendered.push([name, data]), `<h1>view ${name}</h1>`) }) as unknown as View,
      exists: (name: string) => existing.includes(name),
      share: () => undefined,
      composer: () => undefined,
      renderToString: async () => '',
    }
    return { factory, rendered }
  }

  test('errors.{status} views, then errors.4xx/5xx, then the minimal page', async () => {
    const { app, router, get } = await setup()
    router.get('/missing', () => abort(404))
    router.get('/gone', () => abort(410))
    router.get('/teapot', () => abort(418))
    const { factory, rendered } = views(['errors.404', 'errors.4xx'])
    app.instance(ViewFactory, factory)
    expect(await (await get('/missing')).text()).toBe('<h1>view errors.404</h1>')
    expect(await (await get('/gone')).text()).toBe('<h1>view errors.4xx</h1>')
    expect(rendered[0]![1]).toMatchObject({ status: 404, message: 'Not Found' })
    app.instance(ViewFactory, views([]).factory)
    const minimal = await get('/teapot')
    expect([minimal.status, minimal.headers.get('content-type'), await minimal.text()]).toEqual([
      418, 'text/html; charset=utf-8', minimalPage(418, "I'm a teapot"),
    ])
  })

  test("statusText(): Laravel's own wording, Symfony's for the other 4xx and 5xx statuses, else Error or Server Error", () => {
    expect([statusText(500), statusText(419), statusText(413), statusText(422)]).toEqual([
      'Server Error', 'Page Expired', 'Content Too Large', 'Unprocessable Content',
    ])
    expect([statusText(418), statusText(451), statusText(501)]).toEqual([
      "I'm a teapot", 'Unavailable For Legal Reasons', 'Not Implemented',
    ])
    expect([statusText(499), statusText(599)]).toEqual(['Error', 'Server Error'])
  })

  test('403 pages show the abort message; other pages show the status text', async () => {
    const { router, get } = await setup()
    router.get('/forbidden', () => abort(403, 'Members only'))
    router.get('/missing', () => abort(404, 'internal detail'))
    expect(await (await get('/forbidden')).text()).toContain('Members only')
    const missing = await (await get('/missing')).text()
    expect(missing).toContain('Not Found')
    expect(missing).not.toContain('internal detail')
  })

  test('the debug page (app.debug) shows the escaped message and a source excerpt, for non-HTTP errors only', async () => {
    const { router, get } = await setup({ app: { debug: true } })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    router.get('/crash', () => { throw new Error('<b>broken</b>', { cause: new Error('root cause') }) })
    router.get('/missing', () => abort(404))
    const page = await (await get('/crash')).text()
    expect(page).toContain('&#60;b&#62;broken&#60;/b&#62;')
    expect(page).toContain('ErrorHandler.test.ts')
    expect(page).toContain('root cause')
    expect(page).toContain('GET http://app.test/crash')
    expect(await (await get('/missing')).text()).toBe(minimalPage(404, 'Not Found'))
  })

  test('without debug, a crash renders the generic 500 page with no details', async () => {
    const { router, get } = await setup()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    router.get('/crash', () => { throw new Error('secret') })
    const response = await get('/crash')
    expect([response.status, await response.text()]).toEqual([500, minimalPage(500, 'Server Error')])
  })
})

describe('custom rendering', () => {
  test('render callbacks run first; undefined falls through; errors may render themselves; HttpResponseException passes through', async () => {
    const { app, router, get, handler } = await setup()
    // This test's own Errors ('custom', 'self') are plain Errors and get reported through console.error
    // (there's no LogManager bound in setup()); the HttpResponseException carried through /carry is an Http-kind
    // error and is never reported. Spy so the run's output stays clean, and assert the count matches that.
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const seen: unknown[] = []
    app.instance(ExceptionCallbacks, [
      (e: ExceptionsConfigurator) =>
        e
          .render((error, request) => (seen.push((request as HttpRequest).path()), undefined))
          .render((error) => ((error as Error).message === 'custom' ? new Response('custom page', { status: 409 }) : undefined)),
    ])
    applyExceptionCallbacks(app, handler)
    class Renderable extends Error {
      render() { return new Response('self rendered', { status: 402 }) }
    }
    router.get('/custom', () => { throw new Error('custom') })
    router.get('/self', () => { throw new Renderable('x') })
    router.get('/carry', () => { throw new HttpResponseException(new Response('carried', { status: 201 })) })
    expect([(await get('/custom')).status, (await get('/self')).status, (await get('/carry')).status]).toEqual([409, 402, 201])
    expect(seen).toEqual(['custom', 'self', 'carry'])
    expect(consoleError).toHaveBeenCalledTimes(2)
  })

  test("an error's headers are added to a rendered response whose headers can't change (a fetch() response)", async () => {
    const { app, router, get } = await setup()
    const immutable = { toResponse: () => Response.redirect('http://app.test/login', 302) }
    app.instance(Redirector, { to: () => immutable, guest: () => immutable, back: () => immutable } as unknown as Redirector)
    router.get('/expired', () => {
      throw oriel('Authentication', 'Unauthenticated.', { headers: { 'x-reason': 'expired' } })
    })
    const response = await get('/expired')
    expect([response.status, response.headers.get('location'), response.headers.get('x-reason')]).toEqual([302, 'http://app.test/login', 'expired'])
  })

  test('render() also accepts the raw Request', async () => {
    const { handler } = await setup()
    const response = await handler.render(new Request('http://app.test/x', { headers: JSON_HEADERS }), oriel('Http', '', { status: 404 }))
    expect(await response.json()).toEqual({ message: 'Not Found' })
  })
})

describe('reporting', () => {
  test('expected kinds and dontReport classes are never reported', async () => {
    const { handler, app } = await setup()
    class Ignored extends Error {}
    applyExceptionCallbacks(app, handler)
    handler.ignore(Ignored)
    for (const kind of ['Http', 'ModelNotFound', 'Validation', 'Authentication', 'Authorization', 'TokenMismatch'] as const) {
      expect(handler.shouldReport(oriel(kind))).toBe(false)
    }
    expect(handler.shouldReport(new Ignored())).toBe(false)
    expect(handler.shouldReport(new Error('x'))).toBe(true)
  })

  test('reports go to the LogManager when bound, once per error; callbacks returning false stop the log', async () => {
    const { app, handler } = await setup()
    const logged: unknown[] = []
    app.instance(LogManager, { error: (message: string, context?: Record<string, unknown>) => logged.push([message, context]) } as unknown as LogManager)
    const error = new Error('db down')
    await handler.report(error)
    await handler.report(error)
    expect(logged).toEqual([['db down', { exception: error }]])

    const callbackSeen: unknown[] = []
    handler.reportUsing((e) => void callbackSeen.push(e))
    handler.reportUsing((e) => ((e as Error).message === 'quiet' ? false : undefined))
    await handler.report(new Error('quiet'))
    expect(logged).toHaveLength(1)
    expect(callbackSeen).toHaveLength(1)
  })

  test('without a LogManager, reports go to console.error', async () => {
    const { handler } = await setup()
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await handler.report(new Error('x'))
    expect(consoleError).toHaveBeenCalledOnce()
  })
})
