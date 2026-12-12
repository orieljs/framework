import type { HttpResponse } from '@orieljs/contracts'
import { CurrentRoute, ViewFactory, type Middleware, type View } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { BaseRouter, resourceRoutes, type RouteDefinition } from '@orieljs/routing'
import { afterEach, describe, expect, test } from 'vitest'

afterEach(() => Container.setInstance(undefined))

class PostController {
  index() { return 'index' }
  show() { return 'show' }
}
class Authenticate implements Middleware {
  async handle(_request: never, next: (r: never) => Promise<HttpResponse | Response>) { return next(_request) }
}
const summary = (routes: readonly RouteDefinition[]) =>
  routes.map((r) => `${r.methods.join('|')} ${r.uri} ${r.getName() ?? '-'} ${r.getActionName()}`)

describe('verbs', () => {
  test('each verb registers its methods; GET implies HEAD; match() and any()', () => {
    const router = new BaseRouter()
    router.get('/a', () => 'x')
    router.post('/a', () => 'x')
    router.put('a', () => 'x')
    router.patch('a', () => 'x')
    router.delete('a', () => 'x')
    router.options('a', () => 'x')
    router.match(['get', 'post'], 'm', () => 'x')
    router.any('any', () => 'x')
    expect(router.getRoutes().map((r) => r.methods.join('|'))).toEqual([
      'GET|HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'GET|POST|HEAD', 'GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS',
    ])
  })

  test('controller tuples and the last route with a name wins in getByName()', () => {
    const router = new BaseRouter()
    router.get('/one', [PostController, 'index']).name('posts')
    const second = router.get('/two', [PostController, 'show']).name('posts')
    expect(router.getByName('posts')).toBe(second)
    expect(router.has('posts')).toBe(true)
    expect(router.has('posts', 'missing')).toBe(false)
  })

  test('a string action without a group controller is rejected', () => {
    expect(() => new BaseRouter().get('/x', 'show')).toThrow(/Route action \[show\] needs a controller/)
  })
})

describe('groups', () => {
  test('prefix, name and middleware nest and merge like Laravel', async () => {
    const router = new BaseRouter()
    await router.middleware('web').prefix('admin').name('admin.').group(() => {
      router.get('/dashboard', () => 'x').name('dashboard')
      void router.prefix('users').name('users.').middleware(Authenticate).group(() => {
        router.get('{user}', () => 'x').name('show')
      })
    })
    router.get('/outside', () => 'x')
    const [dashboard, user, outside] = router.getRoutes()
    expect([dashboard!.uri, dashboard!.getName(), dashboard!.gatherMiddleware()]).toEqual(['admin/dashboard', 'admin.dashboard', ['web']])
    expect([user!.uri, user!.getName(), user!.gatherMiddleware()]).toEqual(['admin/users/{user}', 'admin.users.show', ['web', Authenticate]])
    expect([outside!.uri, outside!.getName(), outside!.gatherMiddleware()]).toEqual(['outside', undefined, []])
  })

  test('an unawaited synchronous group never leaks into later routes', () => {
    const router = new BaseRouter()
    void router.prefix('api').group(() => {
      router.get('users', () => 'x')
    })
    router.get('users', () => 'y')
    expect(router.getRoutes().map((r) => r.uri)).toEqual(['api/users', 'users'])
  })

  test('an async group keeps its attributes until it settles', async () => {
    const router = new BaseRouter()
    await router.prefix('v1').group(async () => {
      await Promise.resolve()
      router.get('late', () => 'x')
    })
    router.get('after', () => 'x')
    expect(router.getRoutes().map((r) => r.uri)).toEqual(['v1/late', 'after'])
  })

  test('a throwing group callback pops its attributes and rethrows', () => {
    const router = new BaseRouter()
    expect(() => router.prefix('x').group(() => { throw new Error('boom') })).toThrow('boom')
    router.get('y', () => 'x')
    expect(router.getRoutes()[0]!.uri).toBe('y')
  })

  test('controller groups accept method names', async () => {
    const router = new BaseRouter()
    await router.controller(PostController).group(() => {
      router.get('/posts', 'index')
    })
    expect(summary(router.getRoutes())).toEqual(['GET|HEAD posts - PostController@index'])
  })

  test('Route.middleware(...).get() registers one route with the attributes', () => {
    const router = new BaseRouter()
    const route = router.middleware('auth').prefix('me').get('/profile', () => 'x')
    router.get('/free', () => 'x')
    expect([route.uri, route.gatherMiddleware()]).toEqual(['me/profile', ['auth']])
    expect(router.getRoutes()[1]!.gatherMiddleware()).toEqual([])
  })
})

describe('resources', () => {
  test('resource() registers the seven Laravel routes with names, verbs and URIs', () => {
    const router = new BaseRouter()
    router.resource('posts', PostController)
    expect(summary(router.getRoutes())).toEqual([
      'GET|HEAD posts posts.index PostController@index',
      'GET|HEAD posts/create posts.create PostController@create',
      'POST posts posts.store PostController@store',
      'GET|HEAD posts/{post} posts.show PostController@show',
      'GET|HEAD posts/{post}/edit posts.edit PostController@edit',
      'PUT|PATCH posts/{post} posts.update PostController@update',
      'DELETE posts/{post} posts.destroy PostController@destroy',
    ])
  })

  test('apiResource() drops create and edit; only/except/parameters/names apply', () => {
    const router = new BaseRouter()
    router.apiResource('blog-posts', PostController, { except: ['destroy'], names: { index: 'blog.all' } })
    router.resource('photos', PostController, { only: ['show'], parameters: { photos: 'image' } })
    expect(summary(router.getRoutes())).toEqual([
      'GET|HEAD blog-posts blog.all PostController@index',
      'POST blog-posts blog-posts.store PostController@store',
      'GET|HEAD blog-posts/{blog_post} blog-posts.show PostController@show',
      'PUT|PATCH blog-posts/{blog_post} blog-posts.update PostController@update',
      'GET|HEAD photos/{image} photos.show PostController@show',
    ])
  })

  test('nested resources and group prefixes', async () => {
    expect(resourceRoutes('photos.comments', { only: ['show'] })).toEqual([
      { method: 'show', verbs: ['GET', 'HEAD'], uri: 'photos/{photo}/comments/{comment}', name: 'photos.comments.show' },
    ])
    const router = new BaseRouter()
    await router.prefix('admin').name('admin.').group(() => router.resource('users', PostController, { only: ['index'] }))
    expect(summary(router.getRoutes())).toEqual(['GET|HEAD admin/users admin.users.index PostController@index'])
  })
})

describe('redirect, view and fallback routes', () => {
  test('redirect() answers every verb with a 302 (or 301 for permanentRedirect) and fills parameters', async () => {
    const router = new BaseRouter()
    const route = router.redirect('/old/{id}', '/new/{id}')
    const permanent = router.permanentRedirect('/gone', '/here')
    expect(route.methods).toEqual(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'])
    const response = (route.action as (...args: unknown[]) => Response)('a b')
    expect([response.status, response.headers.get('location')]).toEqual([302, '/new/a%20b'])
    expect((permanent.action as () => Response)().status).toBe(301)
  })

  test('view() renders through the ViewFactory with the route parameters merged into the data', () => {
    const root = new Container()
    const made: Array<[string, Record<string, unknown> | undefined]> = []
    root.instance(ViewFactory, {
      make: (name: string, data?: Record<string, unknown>) => (made.push([name, data]), { name } as View),
      exists: () => true,
      share: () => undefined,
      composer: () => undefined,
      renderToString: async () => '',
    })
    const router = new BaseRouter(root)
    const route = router.view('/pages/{page}', 'pages.show', { title: 'Hi' })
    expect(route.methods).toEqual(['GET', 'HEAD'])
    const view = root.run(() => (route.action as (...args: unknown[]) => View)('about'))
    expect(view.name).toBe('pages.show')
    expect(made).toEqual([['pages.show', { title: 'Hi', page: 'about' }]])
  })

  test('fallback() registers a GET route that sorts last', () => {
    const router = new BaseRouter()
    const fallback = router.fallback(() => 'missing')
    router.get('/{page}', () => 'page')
    expect(fallback.isFallback).toBe(true)
    expect(router.getRoutesByMatchOrder().map((r) => r.uri)).toEqual(['{page}', '{fallbackPlaceholder}'])
  })
})

describe('patterns, bindings and middleware registries', () => {
  test('pattern() bumps the version so matchers recompile', () => {
    const router = new BaseRouter()
    const route = router.get('users/{id}', () => 'x')
    expect(route.match('/users/ab', router.getPatterns(), router.getPatternVersion())).toEqual({ id: 'ab' })
    router.patterns({ id: '[0-9]+' })
    expect(router.getPatternVersion()).toBe(1)
    expect(route.match('/users/ab', router.getPatterns(), router.getPatternVersion())).toBeUndefined()
  })

  test('model() and bind() are stored per parameter', () => {
    const router = new BaseRouter()
    class User {}
    const binder = (value: string) => value.toUpperCase()
    router.model('author', User)
    router.bind('code', binder)
    expect(router.getModel('author')).toBe(User)
    expect(router.getBinder('code')).toBe(binder)
    expect(router.getModel('code')).toBeUndefined()
  })

  test('aliases and groups (PC2): web and api start empty; push/prepend skip duplicates', () => {
    const router = new BaseRouter()
    expect(router.getMiddlewareGroups()).toEqual({ web: [], api: [] })
    router.aliasMiddleware('auth', Authenticate)
    router.pushMiddlewareToGroup('web', 'a').pushMiddlewareToGroup('web', 'a').prependMiddlewareToGroup('web', 'b')
    router.middlewareGroup('admin', ['auth', 'web'])
    expect(router.getMiddleware()).toEqual({ auth: Authenticate })
    expect(router.getMiddlewareGroups()).toEqual({ web: ['b', 'a'], api: [], admin: ['auth', 'web'] })
    router.getMiddlewareGroups().web!.push('mutated')
    expect(router.getMiddlewareGroups().web).toEqual(['b', 'a'])
  })

  test('current() reads the route from the request scope only', () => {
    const root = new Container()
    const router = new BaseRouter(root)
    const route = router.get('/x', () => 'x').name('x')
    expect(root.run(() => router.current())).toBeUndefined()
    const scope = root.createScope()
    scope.instance(CurrentRoute, { route, parameters: {}, middleware: [] })
    expect(scope.run(() => router.current())).toBe(route)
    expect(scope.run(() => router.currentRouteName())).toBe('x')
  })
})
