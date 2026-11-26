import { setTimeout as sleep } from 'node:timers/promises'
import {
  ConfigRepository,
  ExceptionHandler,
  HttpKernel,
  HttpRequest,
  Redirector,
  ResponseFactory,
  RouteModelResolver,
  Router,
  type Middleware,
  type Next,
} from '@orieljs/contracts'
import { Container, inject } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import { ClosureKernel } from '../fixtures/ClosureKernel'
import {
  ErrorHandler,
  HttpRedirector,
  HttpResponseFactory,
  HttpServiceProvider,
  IncomingRequest,
  Kernel,
} from '@orieljs/http'
import { PipelineServiceProvider } from '@orieljs/pipeline'
import { RoutingServiceProvider } from '@orieljs/routing'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { makeTempApp, removeTempApps } from '../Routing/tempApp'

afterEach(() => {
  removeTempApps()
  Container.setInstance(undefined)
  vi.restoreAllMocks()
})

const WEB = `import { HttpRequest } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { Route } from '@orieljs/routing'

Route.get('/', () => 'Welcome home').name('home')
Route.get('/posts/{post}', (post: unknown) => ({ post })).name('posts.show')
Route.post('/echo', () => inject(HttpRequest).all())
`

const API = `import { Route } from '@orieljs/routing'

Route.get('/ping', () => ({ pong: true })).name('api.ping')
`

/** Tags responses so the test can see which middleware group ran. */
class TagWeb implements Middleware {
  async handle(request: HttpRequest, next: Next) {
    const response = await next(request)
    response.headers.set('x-group', 'web')
    return response
  }
}
class TagApi implements Middleware {
  async handle(request: HttpRequest, next: Next) {
    const response = await next(request)
    response.headers.set('x-group', 'api')
    return response
  }
}
class Teapot extends Error {}

/** A stand-in for the Database component's resolver: post 1 exists, any other id is missing. */
const resolver: RouteModelResolver = {
  resolve: async (parameter, value) => (parameter === 'post' ? (value === '1' ? { id: 1, title: 'Hello' } : null) : undefined),
  resolveExplicit: async () => null,
}

async function createApp() {
  const base = makeTempApp({ 'routes/web.ts': WEB, 'routes/api.ts': API })
  const app = await Application.configure({ basePath: base })
    .withRouting({ web: 'routes/web.ts', api: 'routes/api.ts', health: '/up' })
    .withMiddleware((middleware) => middleware.web({ append: [TagWeb] }).api({ append: [TagApi] }))
    .withExceptions((exceptions) =>
      exceptions.render((error) => (error instanceof Teapot ? new Response('short and stout', { status: 418 }) : undefined)),
    )
    .withProviders([PipelineServiceProvider, RoutingServiceProvider, HttpServiceProvider])
    .create()
  app.instance(RouteModelResolver, resolver)
  return app
}

const get = (app: Application, path: string, headers: Record<string, string> = {}) =>
  app.handle(new Request(`http://localhost${path}`, { headers }))

describe('bindings', () => {
  test('binds the kernel (replacing a ClosureKernel), the handler, the response factory and the redirector', async () => {
    const app = new Application('/tmp/oriel-http-provider')
    app.instance(ConfigRepository, new Repository({}))
    app.instance(HttpKernel, new ClosureKernel())
    await app.register(HttpServiceProvider)
    expect(app.make(HttpKernel)).toBeInstanceOf(Kernel)
    expect(app.make(HttpKernel)).toBe(app.make(HttpKernel))
    expect(app.make(ExceptionHandler)).toBeInstanceOf(ErrorHandler)
    expect(app.make(ResponseFactory)).toBeInstanceOf(HttpResponseFactory)
    expect(app.make(Redirector)).toBeInstanceOf(HttpRedirector)
    expect(app.bound(HttpRequest)).toBe(false)
  })

  test('merges the http config defaults; values the app set win', async () => {
    const app = new Application('/tmp/oriel-http-provider')
    app.instance(ConfigRepository, new Repository({ http: { trusted_proxies: '*' } }))
    await app.register(HttpServiceProvider)
    const config = app.make(ConfigRepository)
    expect(config.get('http.trusted_proxies')).toBe('*')
    expect(config.get('http.csrf_except')).toEqual([])
    expect(config.get('http.redirect_guests_to')).toBeUndefined()
    expect(Object.keys(config.get<Record<string, unknown>>('http'))).toContain('redirect_users_to')
  })
})

describe('a real application', () => {
  test('serves the routes from routes/web.ts through app.handle()', async () => {
    const app = await createApp()
    const response = await get(app, '/')
    expect([response.status, response.headers.get('content-type'), response.headers.get('x-group')]).toEqual([
      200, 'text/html; charset=utf-8', 'web',
    ])
    expect(await response.text()).toBe('Welcome home')
  })

  test('api routes get the prefix and the api group; the health route answers', async () => {
    const app = await createApp()
    const ping = await get(app, '/api/ping')
    expect([ping.status, ping.headers.get('x-group'), await ping.json()]).toEqual([200, 'api', { pong: true }])
    expect((await get(app, '/up')).status).toBe(200)
  })

  test('the request is created per request in the scope, input is parsed and trimmed, and nothing leaks to the root', async () => {
    const app = await createApp()
    const response = await app.handle(
      new Request('http://localhost/echo', {
        method: 'POST',
        body: JSON.stringify({ name: '  Ann  ', bio: '' }),
        headers: { 'content-type': 'application/json' },
      }),
    )
    expect(await response.json()).toEqual({ name: 'Ann', bio: null })
    expect(app.bound(HttpRequest)).toBe(false)
  })

  test('concurrent requests each see their own request', async () => {
    const app = await createApp()
    app.make(Router).get('/wait/{ms}', async (ms: string) => {
      await sleep(Number(ms))
      const request = inject(HttpRequest)
      return `${request instanceof IncomingRequest}:${request.path()}`
    })
    const [slow, fast] = await Promise.all([get(app, '/wait/25'), get(app, '/wait/0')])
    expect([await slow.text(), await fast.text()]).toEqual(['true:wait/25', 'true:wait/0'])
  })

  test('model binding: a found model is passed to the action, a missing one is a 404 that is never reported', async () => {
    const app = await createApp()
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(await (await get(app, '/posts/1')).json()).toEqual({ post: { id: 1, title: 'Hello' } })
    const json = await get(app, '/posts/999', { accept: 'application/json' })
    expect([json.status, await json.json()]).toEqual([404, { message: 'No query results for model [Post] 999' }])
    const html = await get(app, '/posts/999')
    expect([html.status, html.headers.get('content-type')]).toEqual([404, 'text/html; charset=utf-8'])
    expect(await html.text()).toContain('Not Found')
    expect(logged).not.toHaveBeenCalled()
  })

  test('unknown paths are 404s, rendered by the ErrorHandler', async () => {
    const app = await createApp()
    const response = await get(app, '/missing', { accept: 'application/json' })
    expect([response.status, await response.json()]).toEqual([404, { message: 'The route missing could not be found.' }])
  })

  test('withExceptions() render callbacks reach the handler', async () => {
    const app = await createApp()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    app.make(Router).get('/teapot', () => {
      throw new Teapot('brewing')
    })
    const response = await get(app, '/teapot')
    expect([response.status, await response.text()]).toEqual([418, 'short and stout'])
  })
})
