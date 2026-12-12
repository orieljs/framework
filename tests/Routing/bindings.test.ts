import type { HttpResponse } from '@orieljs/contracts'
import {
  CurrentRoute,
  ExceptionHandler,
  HttpKernel,
  HttpRequest as HttpRequestToken,
  RateLimiter as RateLimiterToken,
  RouteModelResolver,
  type Class,
  type HttpRequest,
  type Middleware,
  type Next,
} from '@orieljs/contracts'
import { CacheRateLimiter, MemoryStore, Repository } from '@orieljs/cache'
import { BindingResolutionError, Container, inject } from '@orieljs/container'
import { Kernel } from '@orieljs/http'
import { RouteModelNotFoundError, ThrottleRequests, type BaseRouter } from '@orieljs/routing'
import { afterEach, describe, expect, test } from 'vitest'
import { fakeRequest, makeRouterApp, recordingHandler, send } from './support'

afterEach(() => Container.setInstance(undefined))

class Post {
  constructor(readonly id: string, readonly slug: string) {}
}
class User {
  constructor(readonly id: string) {}
}

const posts = [new Post('1', 'hello'), new Post('2', 'world')]
const users = [new User('7')]

/** Stands in for the Database component's resolver: {post} → Post by naming convention. */
function fakeResolver(calls: unknown[] = []): RouteModelResolver {
  const models: Record<string, Class<unknown>> = { post: Post, user: User }
  const find = (model: Class<unknown>, value: string, field = 'id') =>
    (model === Post ? posts : users).find((row) => String((row as unknown as Record<string, unknown>)[field]) === value) ?? null
  return {
    resolve: async (parameter, value, field) => {
      calls.push(['resolve', parameter, value, field])
      const model = models[parameter]
      return model === undefined ? undefined : find(model, value, field)
    },
    resolveExplicit: async (model, value, field) => {
      calls.push(['explicit', model.name, value, field])
      return find(model, value, field)
    },
  }
}

describe('implicit binding', () => {
  test('parameters named after models are resolved; others stay strings; order is the URI order', async () => {
    const { app, router } = await makeRouterApp()
    const calls: unknown[] = []
    app.instance(RouteModelResolver, fakeResolver(calls))
    router.get('/posts/{post}/tabs/{tab}', (post: Post, tab: string) => `${post.slug}:${tab}`)
    expect(await (await send(app, router, 'GET', '/posts/2/tabs/info')).text()).toBe('world:info')
    expect(calls).toEqual([['resolve', 'post', '2', undefined], ['resolve', 'tab', 'info', undefined]])
  })

  test('{post:slug} binds by column', async () => {
    const { app, router } = await makeRouterApp()
    app.instance(RouteModelResolver, fakeResolver())
    router.get('/blog/{post:slug}', (post: Post) => post.id)
    expect(await (await send(app, router, 'GET', '/blog/hello')).text()).toBe('1')
  })

  test('a missing row is a ModelNotFound error (404), never a 500', async () => {
    const { app, router } = await makeRouterApp()
    app.instance(RouteModelResolver, fakeResolver())
    router.get('/posts/{post}', () => 'never')
    const error = (await send(app, router, 'GET', '/posts/99').catch((e: unknown) => e)) as RouteModelNotFoundError
    expect(error).toBeInstanceOf(RouteModelNotFoundError)
    expect([error.kind, error.status, error.model, error.ids]).toEqual(['ModelNotFound', 404, 'Post', ['99']])
  })

  test('missing optional parameters are not resolved; without a resolver, values stay strings', async () => {
    const { app, router } = await makeRouterApp()
    router.get('/posts/{post?}', (post = 'none') => String(post))
    expect(await (await send(app, router, 'GET', '/posts')).text()).toBe('none')
    expect(await (await send(app, router, 'GET', '/posts/5')).text()).toBe('5')

    // With a resolver bound, a missing optional parameter is still never resolved.
    const fresh = await makeRouterApp()
    const calls: unknown[] = []
    fresh.app.instance(RouteModelResolver, {
      resolve: async (parameter: string, value: string, field?: string) => {
        calls.push(['resolve', parameter, value, field])
        return undefined
      },
      resolveExplicit: async () => undefined,
    })
    fresh.router.get('/posts/{post?}', (post = 'none') => String(post))
    expect(await (await send(fresh.app, fresh.router, 'GET', '/posts')).text()).toBe('none')
    expect(calls).toEqual([])
    expect(await (await send(fresh.app, fresh.router, 'GET', '/posts/5')).text()).toBe('5')
    expect(calls).toEqual([['resolve', 'post', '5', undefined]])
  })

  test('middleware see the bound models through the current route', async () => {
    const { app, router } = await makeRouterApp()
    app.instance(RouteModelResolver, fakeResolver())
    let seen: unknown
    class Peek {
      async handle(request: never, next: (request: never) => Promise<HttpResponse | Response>) {
        seen = inject(CurrentRoute).parameters.post
        return next(request)
      }
    }
    router.get('/posts/{post}', () => 'ok').middleware(Peek)
    await send(app, router, 'GET', '/posts/1')
    expect(seen).toBe(posts[0])
  })
})

describe('explicit binding', () => {
  test('Route.model() uses resolveExplicit and 404s when nothing is found', async () => {
    const { app, router } = await makeRouterApp()
    const calls: unknown[] = []
    app.instance(RouteModelResolver, fakeResolver(calls))
    router.model('author', User)
    router.get('/authors/{author}', (author: User) => `user ${author.id}`)
    expect(await (await send(app, router, 'GET', '/authors/7')).text()).toBe('user 7')
    expect(calls).toEqual([['explicit', 'User', '7', undefined]])
    await expect(send(app, router, 'GET', '/authors/8')).rejects.toMatchObject({ kind: 'ModelNotFound', model: 'User' })
  })

  test('Route.model() without a resolver fails clearly', async () => {
    const { app, router } = await makeRouterApp()
    router.model('author', User)
    router.get('/authors/{author}', () => 'x')
    await expect(send(app, router, 'GET', '/authors/7')).rejects.toBeInstanceOf(BindingResolutionError)
  })

  test('Route.bind() callbacks win over models and may be async', async () => {
    const { app, router } = await makeRouterApp()
    app.instance(RouteModelResolver, fakeResolver())
    router.bind('post', async (value) => ({ custom: value.toUpperCase() }))
    router.get('/posts/{post}', (post: { custom: string }) => post.custom)
    expect(await (await send(app, router, 'GET', '/posts/abc')).text()).toBe('ABC')
  })
})

describe('binding order (Laravel middleware priority)', () => {
  const log: string[] = []

  class StartSession implements Middleware {
    async handle(request: HttpRequest, next: Next) {
      log.push('session:start')
      const response = await next(request)
      log.push(`session:save:${response.status}`)
      return response
    }
  }
  /** Signed in when the request has an X-User header; otherwise redirects to /login. */
  class Authenticate implements Middleware {
    async handle(request: HttpRequest, next: Next) {
      log.push('auth')
      if (request.header('x-user') === undefined) return new Response(null, { status: 302, headers: { Location: '/login' } })
      return next(request)
    }
  }
  class Authorize implements Middleware {
    async handle(request: HttpRequest, next: Next, ability = '', parameter = '') {
      const model = inject(CurrentRoute).parameters[parameter]
      log.push(`can:${ability}:${model instanceof Post ? `Post ${model.id}` : String(model)}`)
      return next(request)
    }
  }

  /** `can:` is listed before `auth` on purpose: priority, not listing order, decides. */
  async function setup() {
    log.length = 0
    const { app, router } = await makeRouterApp()
    const calls: unknown[] = []
    app.instance(RouteModelResolver, fakeResolver(calls))
    router.aliasMiddleware('auth', Authenticate).aliasMiddleware('can', Authorize)
    router.middlewareGroup('web', [StartSession])
    await router.middleware('web').group(() => {
      router.get('/posts/{post}', (post: Post) => post.slug).middleware('can:update,post', 'auth')
    })
    return { app, router, calls }
  }

  test('a guest hitting a missing model behind auth gets the login redirect, and nothing is looked up', async () => {
    const { app, router, calls } = await setup()
    const response = await send(app, router, 'GET', '/posts/999')
    expect([response.status, response.headers.get('location')]).toEqual([302, '/login'])
    expect(calls).toEqual([])
    expect(log).toEqual(['session:start', 'auth', 'session:save:302'])
  })

  test('can:update,post runs after binding and sees the bound model', async () => {
    const { app, router } = await setup()
    const response = await send(app, router, 'GET', '/posts/2', { 'x-user': '7' })
    expect(await response.text()).toBe('world')
    expect(log).toEqual(['session:start', 'auth', 'can:update:Post 2', 'session:save:200'])
  })

  test('a binding 404 is rendered after the session has started, and the session still saves', async () => {
    const { app, router } = await setup()
    const handler = recordingHandler()
    app.instance(ExceptionHandler, {
      ...handler,
      render: async (request: unknown, error: unknown) => {
        log.push('render')
        return handler.render(request, error)
      },
    })
    const response = await send(app, router, 'GET', '/posts/999', { 'x-user': '7' })
    expect(response.status).toBe(404)
    expect(log).toEqual(['session:start', 'auth', 'render', 'session:save:404'])
  })
})

describe('throttle and binding', () => {
  /** Dispatches like the kernel, from one client IP (what ThrottleRequests keys a guest by). */
  function fromIp(app: Container, router: BaseRouter, path: string): Promise<HttpResponse | Response> {
    const scope = app.createScope()
    const request = Object.assign(fakeRequest('GET', `http://localhost${path}`), { ip: () => '10.0.0.1', user: async () => undefined })
    scope.instance(HttpRequestToken, request)
    return scope.run(() => router.dispatch(request))
  }

  async function throttled(limit: string) {
    const { app, router } = await makeRouterApp()
    const calls: unknown[] = []
    const store = new Repository(new MemoryStore())
    app.instance(ExceptionHandler, recordingHandler())
    app.instance(RateLimiterToken, new CacheRateLimiter(() => store))
    app.instance(RouteModelResolver, fakeResolver(calls))
    router.aliasMiddleware('throttle', ThrottleRequests)
    router.get('/posts/{post}', (post: Post) => post.slug).middleware(`throttle:${limit}`)
    return { app, router, calls }
  }

  test('a throttled request with a model parameter answers 429 without a lookup', async () => {
    const { app, router, calls } = await throttled('1,1')
    expect((await fromIp(app, router, '/posts/1')).status).toBe(200)
    expect((await fromIp(app, router, '/posts/1')).status).toBe(429)
    expect(calls).toHaveLength(1)
  })

  test("a missing model's 404 counts toward the limit", async () => {
    const { app, router } = await throttled('2,1')
    expect((await fromIp(app, router, '/posts/999')).status).toBe(404)
    expect((await fromIp(app, router, '/posts/999')).status).toBe(404)
    expect((await fromIp(app, router, '/posts/999')).status).toBe(429)
  })

  test('throttle runs after the web group and auth, and before binding and can:', async () => {
    const log: string[] = []
    const record = (name: string) =>
      class implements Middleware {
        async handle(request: HttpRequest, next: Next, ability = '', parameter = '') {
          const model = parameter === '' ? undefined : inject(CurrentRoute).parameters[parameter]
          log.push(model instanceof Post ? `${name}:${ability}:Post ${model.id}` : name)
          return next(request)
        }
      }
    const { app, router } = await makeRouterApp()
    const resolver = fakeResolver()
    app.instance(RouteModelResolver, { ...resolver, resolve: async (...args: Parameters<RouteModelResolver['resolve']>) => (log.push('bind'), resolver.resolve(...args)) })
    router.aliasMiddleware('auth', record('auth')).aliasMiddleware('can', record('can')).aliasMiddleware('throttle', record('throttle'))
    router.middlewareGroup('web', [record('session:start')])
    await router.middleware('web').group(() => {
      router.get('/posts/{post}', (post: Post) => post.slug).middleware('throttle', 'can:update,post', 'auth')
    })
    expect(await (await send(app, router, 'GET', '/posts/2')).text()).toBe('world')
    expect(log).toEqual(['session:start', 'auth', 'throttle', 'bind', 'can:update:Post 2'])
  })
})

test('through the kernel, a missing model renders as 404 with the handler', async () => {
  const { app, router } = await makeRouterApp()
  app.instance(RouteModelResolver, fakeResolver())
  const handler = recordingHandler()
  app.instance(ExceptionHandler, handler)
  app.instance(HttpKernel, new Kernel(app))
  router.get('/posts/{post}', () => 'never')
  const response = await app.handle(new Request('http://localhost/posts/99', { headers: { accept: 'application/json' } }))
  expect(response.status).toBe(404)
  expect(await response.json()).toEqual({ message: 'No query results for model [Post] 99' })
  expect(handler.reported).toHaveLength(1)
})
