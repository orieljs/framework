import { ConfigRepository, HttpRequest, Session } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { IncomingRequest } from '@orieljs/http'
import { BaseRouter, BaseUrlGenerator, buildQuery, RouteNotDefinedError, UrlGenerationError } from '@orieljs/routing'
import { afterEach, describe, expect, test } from 'vitest'
import { fakeRequest } from './support'

afterEach(() => Container.setInstance(undefined))

class Post {
  constructor(readonly id: number, readonly slug: string) {}
  getRouteKey() { return this.id }
}

function setup(config: Record<string, unknown> = { app: { url: 'https://example.test/' } }) {
  const root = new Container()
  root.instance(ConfigRepository, new Repository(config))
  const router = new BaseRouter(root)
  const url = new BaseUrlGenerator(router, root)
  router.get('/', () => 'home').name('home')
  router.get('/posts/{post}', () => 'x').name('posts.show')
  router.get('/posts/{post}/comments/{comment?}', () => 'x').name('comments')
  router.get('/articles/{post:slug}', () => 'x').name('articles.show')
  router.get('/files/{name}.{ext?}', () => 'x').name('files')
  router.get('/docs/{path}', () => 'x').where('path', '.*').name('docs')
  return { root, router, url }
}

function inRequest(root: Container, href: string, headers: Record<string, string> = {}) {
  const scope = root.createScope()
  scope.instance(HttpRequest, fakeRequest('GET', href, headers))
  return scope
}

describe('to() and asset()', () => {
  test('uses config app.url outside a request and the request origin inside one', () => {
    const { root, url } = setup()
    expect(url.to('/posts/')).toBe('https://example.test/posts')
    expect(url.to('/')).toBe('https://example.test')
    expect(url.to('posts', {}, false)).toBe('/posts')
    expect(inRequest(root, 'http://app.local:8000/x').run(() => url.to('a'))).toBe('http://app.local:8000/a')
  })

  test('full URLs pass through; the query is built like http_build_query', () => {
    const { url } = setup()
    expect(url.to('https://other.test/x', { a: 1 })).toBe('https://other.test/x?a=1')
    expect(url.to('mailto:a@b.c')).toBe('mailto:a@b.c')
    expect(url.to('/search?q=1', { page: 2 })).toBe('https://example.test/search?q=1&page=2')
    expect(buildQuery({ a: [1, 2], b: { c: 'x y' }, d: null, e: true })).toBe('a%5B0%5D=1&a%5B1%5D=2&b%5Bc%5D=x%20y&e=1')
  })

  test('an empty app.asset_url is no asset URL', () => {
    expect(setup({ app: { url: 'https://example.test', asset_url: '' } }).url.asset('css/app.css')).toBe('https://example.test/css/app.css')
  })

  test('asset() prefers app.asset_url', () => {
    expect(setup().url.asset('/css/app.css')).toBe('https://example.test/css/app.css')
    expect(setup({ app: { asset_url: 'https://cdn.test' } }).url.asset('js/app.js')).toBe('https://cdn.test/js/app.js')
    expect(setup({}).url.asset('x.png')).toBe('http://localhost/x.png')
  })
})

describe('route()', () => {
  test('fills positional, named and model parameters in URI order', () => {
    const { url } = setup()
    expect(url.route('home')).toBe('https://example.test')
    expect(url.route('posts.show', 5)).toBe('https://example.test/posts/5')
    expect(url.route('posts.show', new Post(7, 'hello'))).toBe('https://example.test/posts/7')
    expect(url.route('comments', [1, 2], false)).toBe('/posts/1/comments/2')
    expect(url.route('comments', { comment: 9, post: 3 })).toBe('https://example.test/posts/3/comments/9')
    expect(url.route('articles.show', new Post(7, 'hello'))).toBe('https://example.test/articles/hello')
  })

  test('optional parameters may be omitted; extra named values become the query; values are encoded', () => {
    const { url } = setup()
    expect(url.route('comments', 1)).toBe('https://example.test/posts/1/comments')
    expect(url.route('files', { name: 'report' })).toBe('https://example.test/files/report.')
    expect(url.route('posts.show', { post: 'a b/c', page: 2, sort: 'new' })).toBe(
      'https://example.test/posts/a%20b%2Fc?page=2&sort=new',
    )
    expect(url.route('posts.show', [1, 'dropped'])).toBe('https://example.test/posts/1')
  })

  test("a parameter whose where() takes slashes keeps them, each segment encoded", () => {
    const { url } = setup()
    expect(url.route('docs', { path: 'guides/getting started.md' })).toBe('https://example.test/docs/guides/getting%20started.md')
  })

  test('unknown names and missing parameters throw Laravel errors', () => {
    const { url } = setup()
    expect(() => url.route('nope')).toThrow(RouteNotDefinedError)
    expect(() => url.route('posts.show')).toThrow(UrlGenerationError)
    expect(() => url.route('posts.show')).toThrow('[Missing parameter: post]')
    expect(url.hasRoute('home')).toBe(true)
    expect(url.hasRoute('nope')).toBe(false)
  })
})

describe('current() and previous()', () => {
  test('current() and full() come from the request', () => {
    const { root, url } = setup()
    const scope = inRequest(root, 'http://app.local/posts/1?tab=2')
    expect(scope.run(() => url.current())).toBe('http://app.local/posts/1')
    expect(scope.run(() => url.full())).toBe('http://app.local/posts/1?tab=2')
    expect(url.current()).toBe('https://example.test')
  })

  test('previous(): Referer, then the session, then the fallback, then the root', () => {
    const { root, url } = setup()
    let previous: string | undefined = '/from-session'
    root.scoped(Session, () => ({ previousUrl: () => previous }) as unknown as Session)
    expect(inRequest(root, 'http://app.local/x', { referer: 'http://app.local/form' }).run(() => url.previous())).toBe(
      'http://app.local/form',
    )
    expect(inRequest(root, 'http://app.local/x').run(() => url.previous())).toBe('http://app.local/from-session')
    previous = undefined
    expect(inRequest(root, 'http://app.local/x').run(() => url.previous('/home'))).toBe('http://app.local/home')
    expect(inRequest(root, 'http://app.local/x').run(() => url.previous())).toBe('http://app.local')
    expect(url.previous()).toBe('https://example.test')
  })
})

test("buildQuery and to() encode !'()* (RFC 3986, as PHP's http_build_query)", () => {
  expect(buildQuery({ q: "it's (big)*!" })).toBe('q=it%27s%20%28big%29%2A%21')
  expect(setup().url.to('/search', { q: "it's (big)*!" })).toBe('https://example.test/search?q=it%27s%20%28big%29%2A%21')
})

// Guard (Review Focus 2).
test('the value reads back the same through a real request', () => {
  const href = setup().url.to('/search', { q: "it's (big)*!" })
  expect(new IncomingRequest(new Request(href)).query('q')).toBe("it's (big)*!")
})
