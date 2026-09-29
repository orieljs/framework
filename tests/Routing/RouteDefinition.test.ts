import {
  compareRoutes,
  MethodNotAllowedHttpError,
  normalizePath,
  normalizeUri,
  NotFoundHttpError,
  parseParameters,
  RouteDefinition,
  RouteModelNotFoundError,
  RouteNotDefinedError,
  UrlGenerationError,
} from '@orieljs/routing'
import { describe, expect, test } from 'vitest'

const route = (uri: string, methods: string[] = ['GET', 'HEAD']) => new RouteDefinition(methods, uri, () => 'ok')
class PostController {
  show() { return 'post' }
}

describe('URIs and paths', () => {
  test('normalizeUri trims slashes and keeps "/" for the root, like Laravel', () => {
    expect(normalizeUri('/posts/')).toBe('posts')
    expect(normalizeUri('')).toBe('/')
    expect(normalizeUri('/')).toBe('/')
  })

  test('normalizePath gives "" for the root and drops trailing slashes', () => {
    expect(normalizePath('/')).toBe('')
    expect(normalizePath('/posts/')).toBe('/posts')
    expect(normalizePath('//a//')).toBe('/a')
  })

  test('parseParameters reads names, optional markers and binding fields in URI order', () => {
    expect(parseParameters('posts/{post}/comments/{comment:slug?}')).toEqual([
      { name: 'post', optional: false, field: undefined },
      { name: 'comment', optional: true, field: 'slug' },
    ])
  })
})

describe('matching', () => {
  test('static routes match exactly', () => {
    expect(route('/posts').match('/posts')).toEqual({})
    expect(route('/posts').match('/posts/1')).toBeUndefined()
    expect(route('/').match('')).toEqual({})
    expect(route('/').match('/x')).toBeUndefined()
  })

  test('required parameters capture one decoded segment', () => {
    expect(route('users/{name}').match('/users/J%C3%BCrgen')).toEqual({ name: 'Jürgen' })
    expect(route('users/{name}').match('/users')).toBeUndefined()
    expect(route('users/{name}').match('/users/a/b')).toBeUndefined()
  })

  test('a malformed escape keeps the raw value instead of throwing', () => {
    expect(route('files/{name}').match('/files/%E0%A4%A')).toEqual({ name: '%E0%A4%A' })
  })

  test('optional parameters may be missing', () => {
    expect(route('posts/{post?}').match('/posts')).toEqual({ post: undefined })
    expect(route('posts/{post?}').match('/posts/5')).toEqual({ post: '5' })
    expect(route('{slug?}').match('')).toEqual({ slug: undefined })
  })

  test('where() constrains a parameter; the object form sets several', () => {
    const numeric = route('users/{id}').where('id', '[0-9]+')
    expect(numeric.match('/users/12')).toEqual({ id: '12' })
    expect(numeric.match('/users/ab')).toBeUndefined()
    const both = route('{year}/{slug}').where({ year: '\\d{4}', slug: '[a-z-]+' })
    expect(both.match('/2026/hello-world')).toEqual({ year: '2026', slug: 'hello-world' })
    expect(both.match('/26/hello')).toBeUndefined()
  })

  test('where() patterns with alternation and groups stay scoped to their parameter', () => {
    expect(route('sort/{dir}').where('dir', 'asc|desc').match('/sort/desc')).toEqual({ dir: 'desc' })
    expect(route('sort/{dir}').where('dir', '(asc|desc)').match('/sort/up')).toBeUndefined()
  })

  test('global patterns apply unless the route overrides them, and recompile when the version changes', () => {
    const r = route('users/{id}')
    expect(r.match('/users/ab', {}, 0)).toEqual({ id: 'ab' })
    expect(r.match('/users/ab', { id: '\\d+' }, 1)).toBeUndefined()
    r.where('id', '[a-z]+')
    expect(r.match('/users/ab', { id: '\\d+' }, 1)).toEqual({ id: 'ab' })
  })

  test('{post:slug} captures the value and records the binding field', () => {
    const r = route('posts/{post:slug}')
    expect(r.match('/posts/hello')).toEqual({ post: 'hello' })
    expect(r.parameters).toEqual([{ name: 'post', optional: false, field: 'slug' }])
  })

  test('several parameters can share a segment', () => {
    expect(route('files/{name}.{ext}').match('/files/report.pdf')).toEqual({ name: 'report', ext: 'pdf' })
  })

  test('fallback routes match every path, including the root', () => {
    const fallback = new RouteDefinition(['GET', 'HEAD'], '{fallbackPlaceholder}', () => 'fallback', { fallback: true })
    expect(fallback.match('')).toEqual({ fallbackPlaceholder: undefined })
    expect(fallback.match('/any/deep/path')).toEqual({ fallbackPlaceholder: 'any/deep/path' })
  })

  test('a fallback under a prefix only matches paths under that prefix', () => {
    const fallback = new RouteDefinition(['GET', 'HEAD'], 'api/{fallbackPlaceholder}', () => 'fallback', { fallback: true })
    expect(fallback.match('/api')).toEqual({ fallbackPlaceholder: undefined })
    expect(fallback.match('/api/anything/deep')).toEqual({ fallbackPlaceholder: 'anything/deep' })
    expect(fallback.match('/about')).toBeUndefined()
    expect(fallback.match('/apical')).toBeUndefined()
    expect(fallback.match('')).toBeUndefined()
    const tenant = new RouteDefinition(['GET'], '{tenant}/admin/{fallbackPlaceholder}', () => 'x', { fallback: true })
    expect(tenant.match('/acme/admin/x/y')).toEqual({ tenant: 'acme', fallbackPlaceholder: 'x/y' })
    expect(tenant.match('/acme/blog')).toBeUndefined()
  })
})

describe('the Route contract surface', () => {
  test('methods are uppercased and de-duplicated; uri is normalised', () => {
    const r = route('/posts/', ['get', 'GET', 'head'])
    expect(r.methods).toEqual(['GET', 'HEAD'])
    expect(r.uri).toBe('posts')
  })

  test('name() appends to the group prefix, like Laravel', () => {
    expect(route('a').getName()).toBeUndefined()
    expect(route('a').name('home').getName()).toBe('home')
    const grouped = new RouteDefinition(['GET'], 'dashboard', () => 'x', { namePrefix: 'admin.' })
    expect(grouped.getName()).toBe('admin.')
    expect(grouped.name('dashboard').getName()).toBe('admin.dashboard')
  })

  test('middleware() accumulates after the group middleware (arrays are flattened); withoutMiddleware() records exclusions', () => {
    const r = new RouteDefinition(['GET'], 'a', () => 'x', { middleware: ['web'] })
    r.middleware('auth').middleware(...(['can:edit', 'verified'] as string[]))
    r.middleware(['throttle'] as unknown as string)
    r.withoutMiddleware('verified')
    expect(r.gatherMiddleware()).toEqual(['web', 'auth', 'can:edit', 'verified', 'throttle'])
    expect(r.excludedMiddleware()).toEqual(['verified'])
  })

  test('getActionName() describes closures, controller tuples and string actions', () => {
    expect(route('a').getActionName()).toBe('Closure')
    expect(new RouteDefinition(['GET'], 'a', [PostController, 'show']).getActionName()).toBe('PostController@show')
    expect(new RouteDefinition(['GET'], 'a', 'show', { controller: PostController }).getActionName()).toBe('PostController@show')
  })
})

describe('specificity', () => {
  test('static segments sort before parameters, parameters before optional ones, fallbacks last; ties keep order', () => {
    const show = route('posts/{post}')
    const create = route('posts/create')
    const index = route('posts')
    const optional = route('posts/{post?}')
    const fallback = new RouteDefinition(['GET'], '{fallbackPlaceholder}', () => 'x', { fallback: true })
    const first = route('x/{a}')
    const second = route('x/{b}')
    const sorted = [fallback, optional, show, first, create, second, index].sort(compareRoutes)
    // Ranks compare segment by segment: posts [0] < posts/create [0,0] < posts/{post} = x/{a} = x/{b} [0,1] < posts/{post?} [0,2].
    expect(sorted.map((r) => r.uri)).toEqual([
      'posts', 'posts/create', 'posts/{post}', 'x/{a}', 'x/{b}', 'posts/{post?}', '{fallbackPlaceholder}',
    ])
  })
})

describe('errors', () => {
  test('are OrielErrors with Laravel messages and statuses', () => {
    const notFound = new NotFoundHttpError('posts/9')
    expect([notFound.kind, notFound.status, notFound.message]).toEqual(['Http', 404, 'The route posts/9 could not be found.'])

    const notAllowed = new MethodNotAllowedHttpError('POST', 'posts', ['GET', 'HEAD'])
    expect(notAllowed.status).toBe(405)
    expect(notAllowed.message).toBe('The POST method is not supported for route posts. Supported methods: GET, HEAD.')
    expect(notAllowed.headers).toEqual({ Allow: 'GET, HEAD' })

    const undefinedRoute = new RouteNotDefinedError('login')
    expect([undefinedRoute.kind, undefinedRoute.status, undefinedRoute.message]).toEqual(['Server', 500, 'Route [login] not defined.'])

    const generation = new UrlGenerationError('posts.show', 'posts/{post}', ['post'])
    expect([generation.kind, generation.status]).toEqual(['Server', 500])
    expect(generation.message).toBe('Missing required parameter for [Route: posts.show] [URI: posts/{post}] [Missing parameter: post].')

    const model = new RouteModelNotFoundError('Post', '9')
    expect([model.kind, model.status, model.model, model.ids, model.message]).toEqual([
      'ModelNotFound', 404, 'Post', ['9'], 'No query results for model [Post] 9',
    ])
  })
})
