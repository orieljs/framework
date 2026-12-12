import { HttpResponse } from '@orieljs/support'
import { setTimeout as sleep } from 'node:timers/promises'
import { CurrentRoute, HttpRequest, ViewFactory, type Middleware, type Next } from '@orieljs/contracts'
import { Container, inject } from '@orieljs/container'
import {
  ControllerMethodNotFoundError,
  MethodNotAllowedHttpError,
  MiddlewareNotFoundError,
  NotFoundHttpError,
  resolveMiddleware,
  RoutingError,
  toResponse,
} from '@orieljs/routing'
import { createElement, renderToString, type Renderable } from '@orieljs/view'
import { afterEach, describe, expect, test } from 'vitest'
import { ExceptionHandler, fakeRequest, makeRouterApp, recordingHandler, send } from './support'

afterEach(() => Container.setInstance(undefined))

const log: string[] = []
afterEach(() => void (log.length = 0))

class First implements Middleware {
  async handle(request: HttpRequest, next: Next, ...parameters: string[]) {
    log.push(`first:${parameters.join(',')}`)
    return next(request)
  }
}
class Second implements Middleware {
  async handle(request: HttpRequest, next: Next) {
    log.push('second')
    return next(request)
  }
}
/** Stands in for StartSession: its after-code must run even when the action throws. */
class SavesAfter implements Middleware {
  async handle(request: HttpRequest, next: Next) {
    const response = await next(request)
    log.push(`saved:${response.status}`)
    return response
  }
}

class ShowController {
  private readonly request = inject(HttpRequest)
  async show(post: string, comment: string) {
    await sleep(post === 'slow' ? 20 : 0)
    return { post, comment, path: this.request.path() }
  }
}

describe('matching', () => {
  test('passes parameters to the closure in URI order and converts a string to HTML', async () => {
    const { app, router } = await makeRouterApp()
    router.get('/posts/{post}/comments/{comment}', (post: string, comment: string) => `${post}-${comment}`)
    const response = await send(app, router, 'GET', '/posts/7/comments/9')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(await response.text()).toBe('7-9')
  })

  test('static segments win over parameters whatever the registration order', async () => {
    const { app, router } = await makeRouterApp()
    router.get('/posts/{post}', () => 'show')
    router.get('/posts/create', () => 'create')
    expect(await (await send(app, router, 'GET', '/posts/create')).text()).toBe('create')
    expect(await (await send(app, router, 'GET', '/posts/5')).text()).toBe('show')
  })

  test('a failed where() constraint falls through to the next candidate; global patterns apply', async () => {
    const { app, router } = await makeRouterApp()
    router.get('/users/{id}', () => 'by id').where('id', '[0-9]+')
    router.get('/users/{name}', () => 'by name')
    router.pattern('code', '[A-Z]{3}')
    router.get('/codes/{code}', () => 'code')
    expect(await (await send(app, router, 'GET', '/users/12')).text()).toBe('by id')
    expect(await (await send(app, router, 'GET', '/users/ann')).text()).toBe('by name')
    expect(await (await send(app, router, 'GET', '/codes/ABC')).text()).toBe('code')
    await expect(send(app, router, 'GET', '/codes/abc')).rejects.toBeInstanceOf(NotFoundHttpError)
  })

  test('missing optional parameters arrive as undefined, so default parameters apply', async () => {
    const { app, router } = await makeRouterApp()
    router.get('/greet/{name?}', (name = 'guest') => `hi ${name}`)
    expect(await (await send(app, router, 'GET', '/greet')).text()).toBe('hi guest')
    expect(await (await send(app, router, 'GET', '/greet/bo')).text()).toBe('hi bo')
  })

  test('HEAD is answered by GET routes; OPTIONS gets an automatic 200 with Allow', async () => {
    const { app, router } = await makeRouterApp()
    router.get('/a', () => 'x')
    router.post('/a', () => 'y')
    expect((await send(app, router, 'HEAD', '/a')).status).toBe(200)
    const options = await send(app, router, 'OPTIONS', '/a')
    expect([options.status, options.headers.get('allow')]).toEqual([200, 'GET, HEAD, POST'])
  })

  test('unknown paths throw 404 and wrong methods throw 405 with Allow (without a handler bound)', async () => {
    const { app, router } = await makeRouterApp()
    router.get('/a', () => 'x')
    await expect(send(app, router, 'GET', '/missing')).rejects.toBeInstanceOf(NotFoundHttpError)
    const error = await send(app, router, 'DELETE', '/a').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(MethodNotAllowedHttpError)
    expect((error as MethodNotAllowedHttpError).headers).toEqual({ Allow: 'GET, HEAD' })
  })

  test('the fallback catches unmatched GETs only, and never turns an unknown POST into a 405', async () => {
    const { app, router } = await makeRouterApp()
    router.fallback(() => new Response('custom 404', { status: 404 }))
    router.get('/known', () => 'known')
    expect(await (await send(app, router, 'GET', '/known')).text()).toBe('known')
    expect(await (await send(app, router, 'GET', '/nope/deep')).text()).toBe('custom 404')
    await expect(send(app, router, 'POST', '/nope')).rejects.toBeInstanceOf(NotFoundHttpError)
  })

  test('a fallback registered under a prefix is scoped to it; the most specific fallback wins', async () => {
    const { app, router } = await makeRouterApp()
    void router.prefix('api').group(() => {
      router.fallback(() => new Response('api 404', { status: 404 }))
    })
    expect(await (await send(app, router, 'GET', '/api/missing/deep')).text()).toBe('api 404')
    expect(await (await send(app, router, 'GET', '/api')).text()).toBe('api 404')
    await expect(send(app, router, 'GET', '/about')).rejects.toBeInstanceOf(NotFoundHttpError)
    router.fallback(() => new Response('web 404', { status: 404 }))
    expect(await (await send(app, router, 'GET', '/about')).text()).toBe('web 404')
    expect(await (await send(app, router, 'GET', '/api/missing')).text()).toBe('api 404')
  })
})

describe('controllers and per-request state', () => {
  test('controllers are built in the request scope; concurrent requests keep their own parameters', async () => {
    const { app, router } = await makeRouterApp()
    router.get('/posts/{post}/comments/{comment}', [ShowController, 'show'])
    const [slow, fast] = await Promise.all([
      send(app, router, 'GET', '/posts/slow/comments/1'),
      send(app, router, 'GET', '/posts/fast/comments/2'),
    ])
    expect(await slow.json()).toEqual({ post: 'slow', comment: '1', path: 'posts/slow/comments/1' })
    expect(await fast.json()).toEqual({ post: 'fast', comment: '2', path: 'posts/fast/comments/2' })
  })

  test('the current route and its parameters live in the scope', async () => {
    const { app, router } = await makeRouterApp()
    router.get('/p/{id}', () => {
      const state = app.make(Container).bound(CurrentRoute) ? 'root-leak' : 'ok'
      return `${state}:${router.currentRouteName()}:${String(inject(CurrentRoute).parameters.id)}`
    }).name('p.show')
    expect(await (await send(app, router, 'GET', '/p/3')).text()).toBe('ok:p.show:3')
    expect(router.current()).toBeUndefined()
  })

  test('an invokable class is a route action: Route.get(uri, Controller) calls __invoke in the request scope', async () => {
    class ShowPost {
      private readonly request = inject(HttpRequest)
      __invoke(post: string) {
        return `post ${post} at ${this.request.path()}`
      }
    }
    const { app, router } = await makeRouterApp()
    router.get('/posts/{post}', ShowPost).name('posts.show')
    router.prefix('admin').get('/posts/{post}', ShowPost)
    expect(await (await send(app, router, 'GET', '/posts/4')).text()).toBe('post 4 at posts/4')
    expect(await (await send(app, router, 'GET', '/admin/posts/5')).text()).toBe('post 5 at admin/posts/5')
  })

  test('a missing controller method fails clearly', async () => {
    const { app, router } = await makeRouterApp()
    router.get('/x', [ShowController, 'nope' as never])
    await expect(send(app, router, 'GET', '/x')).rejects.toThrow(new ControllerMethodNotFoundError('ShowController', 'nope'))
  })
})

describe('route middleware', () => {
  test('groups and aliases expand in order, with parameters; duplicates and exclusions drop', async () => {
    const { app, router } = await makeRouterApp()
    router.aliasMiddleware('first', First).aliasMiddleware('second', Second)
    router.middlewareGroup('web', ['first:web', 'second'])
    router.middlewareGroup('admin', ['web', 'first:admin'])
    router.get('/a', () => 'ok').middleware('admin', 'second', 'first:admin')
    router.get('/b', () => 'ok').middleware('web').withoutMiddleware('second')
    await send(app, router, 'GET', '/a')
    expect(log).toEqual(['first:web', 'second', 'first:admin'])
    log.length = 0
    await send(app, router, 'GET', '/b')
    expect(log).toEqual(['first:web'])
  })

  test('resolveMiddleware rejects unknown names and self-including groups', () => {
    expect(() => resolveMiddleware(['nope:1'], [], {}, {})).toThrow(MiddlewareNotFoundError)
    expect(() => resolveMiddleware(['loop'], [], {}, { loop: ['loop'] })).toThrow('Middleware group [loop] includes itself.')
    expect(resolveMiddleware([First, 'f:1'], [], { f: First }, {})).toEqual([
      { cls: First, parameters: [] },
      { cls: First, parameters: ['1'] },
    ])
  })

  test('errors become responses at the innermost stage: outer after-code runs and report() runs once', async () => {
    const { app, router } = await makeRouterApp()
    const handler = recordingHandler()
    app.instance(ExceptionHandler, handler)
    const failure = Object.assign(new Error('nope'), { status: 422 })
    router.get('/fail', () => { throw failure }).middleware(SavesAfter, First)
    const response = await send(app, router, 'GET', '/fail')
    expect(response.status).toBe(422)
    expect(log).toEqual(['first:', 'saved:422'])
    expect(handler.reported).toEqual([failure])
  })

  test('a middleware that throws before next() is rendered at its own stage', async () => {
    const { app, router } = await makeRouterApp()
    app.instance(ExceptionHandler, recordingHandler())
    class Deny implements Middleware {
      async handle(): Promise<Response> { throw Object.assign(new Error('denied'), { status: 403 }) }
    }
    router.get('/deny', () => 'never').middleware(SavesAfter, Deny)
    expect((await send(app, router, 'GET', '/deny')).status).toBe(403)
    expect(log).toEqual(['saved:403'])
  })

  for (const [label, value] of [['nothing', undefined], ['null', null]] as const) {
    test(`a route middleware that returns ${label} is a 500 "Middleware must return a Response."`, async () => {
      const { app, router } = await makeRouterApp()
      const handler = recordingHandler()
      app.instance(ExceptionHandler, handler)
      class Forgetful implements Middleware {
        async handle(request: HttpRequest, next: Next): Promise<Response> {
          await next(request)
          return value as unknown as Response
        }
      }
      router.get('/forgot', () => 'ran').middleware(SavesAfter, Forgetful)
      const response = await send(app, router, 'GET', '/forgot')
      expect(response.status).toBe(500)
      expect(handler.reported).toHaveLength(1)
      expect(handler.reported[0]).toBeInstanceOf(RoutingError)
      expect((handler.reported[0] as Error).message).toBe('Middleware must return a Response.')
      expect(log).toEqual(['saved:500'])
    })
  }

  test('an action that returns nothing is still a 204', async () => {
    const { app, router } = await makeRouterApp()
    app.instance(ExceptionHandler, recordingHandler())
    router.get('/empty', () => undefined).middleware(SavesAfter)
    expect((await send(app, router, 'GET', '/empty')).status).toBe(204)
    expect(log).toEqual(['saved:204'])
  })

  test('a route middleware may return a string, which converts as an action result does', async () => {
    const { app, router } = await makeRouterApp()
    class Short implements Middleware {
      async handle(): Promise<Response> { return 'stopped here' as unknown as Response }
    }
    router.get('/short', () => 'never').middleware(Short)
    const response = await send(app, router, 'GET', '/short')
    expect([response.status, await response.text()]).toEqual([200, 'stopped here'])
  })

  test('middleware may return a Responsable; the built instances are kept for terminate()', async () => {
    const { app, router } = await makeRouterApp()
    class Redirecting implements Middleware {
      async handle(): Promise<Response> {
        return { toResponse: () => new Response(null, { status: 302, headers: { Location: '/login' } }) } as unknown as Response
      }
    }
    let instances: unknown[] = []
    router.get('/r', () => 'never').middleware(First, Redirecting)
    const scope = app.createScope()
    const request = fakeRequest('GET', 'http://localhost/r')
    scope.instance(HttpRequest, request)
    const response = await scope.run(async () => {
      const out = await router.dispatch(request)
      instances = scope.make(CurrentRoute).middleware
      return out
    })
    expect([response.status, response.headers.get('location')]).toEqual([302, '/login'])
    expect(instances.map((instance) => (instance as object).constructor)).toEqual([First, Redirecting])
  })
})

describe('a TSX element', () => {
  async function appWithViews() {
    const { app, router } = await makeRouterApp()
    app.instance(ExceptionHandler, recordingHandler())
    app.instance(ViewFactory, { renderToString: (node: unknown) => renderToString(node as Renderable) } as unknown as ViewFactory)
    return { app, router }
  }

  test('a route that returns a TSX element answers its HTML', async () => {
    const { app, router } = await appWithViews()
    router.get('/hi', () => createElement('h1', { children: 'Hi' }))
    const response = await send(app, router, 'GET', '/hi')
    expect([response.status, response.headers.get('content-type'), await response.text()]).toEqual([
      200,
      'text/html; charset=utf-8',
      '<h1>Hi</h1>',
    ])
  })

  test('an <html> element gets the doctype, as a view does', async () => {
    const { app, router } = await appWithViews()
    router.get('/page', () => createElement('html', { children: createElement('body', { children: 'x' }) }))
    expect(await (await send(app, router, 'GET', '/page')).text()).toBe('<!DOCTYPE html><html><body>x</body></html>')
  })

  test('without a ViewFactory, returning an element is a 500 that names the View provider', async () => {
    const { app, router } = await makeRouterApp()
    const handler = recordingHandler()
    app.instance(ExceptionHandler, handler)
    router.get('/hi', () => createElement('h1', { children: 'Hi' }))
    expect((await send(app, router, 'GET', '/hi')).status).toBe(500)
    expect(handler.reported[0]).toBeInstanceOf(RoutingError)
    expect((handler.reported[0] as Error).message).toBe('Returning a TSX element needs the View service provider.')
  })
})

describe('toResponse', () => {
  test('converts return values the way Laravel does (null is 204 here)', async () => {
    const own = new HttpResponse('own')
    expect(await toResponse(undefined, own)).toBe(own)
    const web = await toResponse(undefined, new Response('x', { status: 201, headers: { 'x-a': '1' } }))
    expect(web).toBeInstanceOf(HttpResponse)
    expect([web.status, web.headers.get('x-a'), await web.text()]).toEqual([201, '1', 'x'])
    expect((await toResponse(undefined, null)).status).toBe(204)
    expect(await (await toResponse(undefined, 42)).text()).toBe('42')
    const json = await toResponse(undefined, { a: 1 })
    expect([json.headers.get('content-type'), await json.json()]).toEqual(['application/json', { a: 1 }])
    expect(await (await toResponse(undefined, [1, 2])).json()).toEqual([1, 2])
    expect(await (await toResponse(undefined, { toArray: () => ({ b: 2 }) })).json()).toEqual({ b: 2 })
    expect(await (await toResponse(undefined, { toJson: () => '{"c":3}' })).json()).toEqual({ c: 3 })
    expect(await (await toResponse(undefined, { toJSON: () => ({ d: 4 }), toArray: () => ({}) })).json()).toEqual({ d: 4 })
    const view = await toResponse(undefined, { name: 'home', render: async () => '<h1>Home</h1>' })
    expect([view.headers.get('content-type'), await view.text()]).toEqual(['text/html; charset=utf-8', '<h1>Home</h1>'])
    expect(await (await toResponse(undefined, { toHtml: () => '<b>x</b>' })).text()).toBe('<b>x</b>')
    const request = { id: 'r' }
    const responsable = await toResponse(request, { toResponse: (r: unknown) => (r === request ? 'from responsable' : 'wrong') })
    expect(await responsable.text()).toBe('from responsable')
  })
})

describe("a route's middleware, resolved once", () => {
  test('middleware added to a group or an alias after the first request applies to the next', async () => {
    const { app, router } = await makeRouterApp()
    router.middlewareGroup('web', [])
    await router.group({ middleware: ['web'] }, () => void router.get('/page', () => 'page'))
    await send(app, router, 'GET', '/page')
    expect(log).toEqual([])
    router.pushMiddlewareToGroup('web', Second)
    await send(app, router, 'GET', '/page')
    expect(log).toEqual(['second'])
    router.aliasMiddleware('first', First)
    router.pushMiddlewareToGroup('web', 'first:x')
    await send(app, router, 'GET', '/page')
    expect(log).toEqual(['second', 'second', 'first:x'])
  })

  test("middleware added to the route itself after the first request applies to the next", async () => {
    const { app, router } = await makeRouterApp()
    const route = router.get('/page', () => 'page')
    await send(app, router, 'GET', '/page')
    route.middleware(Second)
    await send(app, router, 'GET', '/page')
    route.withoutMiddleware(Second)
    await send(app, router, 'GET', '/page')
    expect(log).toEqual(['second'])
  })
})
