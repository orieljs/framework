import { currentRoute, defineRoutes, hasRoute, isCurrentRoute, route, RouteError } from '@orieljs/inertia-client'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

/** route() for names this program's generated RouteList doesn't know (the table is registered at run time). */
const url = route as unknown as (name: string, parameters?: unknown, absolute?: boolean) => string

beforeEach(() => {
  defineRoutes({
    home: { uri: '/', methods: ['GET', 'HEAD'] },
    'posts.index': { uri: 'posts', methods: ['GET', 'HEAD'] },
    'posts.show': { uri: 'posts/{post}', methods: ['GET', 'HEAD'] },
    'posts.store': { uri: 'posts', methods: ['POST'] },
    'posts.slug': { uri: 'posts/{post:slug}', methods: ['GET', 'HEAD'] },
    'posts.comments': { uri: 'posts/{post}/comments/{comment?}', methods: ['GET', 'HEAD'] },
    'users.tab': { uri: 'users/{user}/{tab?}', methods: ['GET', 'HEAD'] },
    'posts.category': { uri: 'posts/category/{category?}', methods: ['GET', 'HEAD'] },
  })
})

afterEach(() => {
  delete (globalThis as { location?: unknown }).location
})

describe('route()', () => {
  test('fills parameters from an object, a value or a list, like the server', () => {
    expect(url('home')).toBe('/')
    expect(url('posts.show', { post: 1 })).toBe('/posts/1')
    expect(url('posts.show', 7)).toBe('/posts/7')
    expect(url('posts.comments', [3, 9])).toBe('/posts/3/comments/9')
  })

  test('model-like objects use their id, or the bound field', () => {
    expect(url('posts.show', { post: { id: 5, slug: 'hello' } })).toBe('/posts/5')
    expect(url('posts.slug', { post: { id: 5, slug: 'hello' } })).toBe('/posts/hello')
  })

  test('a single model-like object is the route\'s only parameter', () => {
    expect(url('posts.show', { id: 5, slug: 'x' })).toBe('/posts/5')
    expect(url('posts.slug', { id: 5, slug: 'x' })).toBe('/posts/x')
    expect(url('posts.show', { post: 1, id: 9 })).toBe('/posts/1?id=9')
  })

  test('an object is not taken as a lone optional parameter\'s value: its keys become the query, like the server', () => {
    expect(url('posts.category', { id: 3 })).toBe('/posts/category?id=3')
    expect(url('posts.category', { category: { id: 3 } })).toBe('/posts/category/3')
  })

  test('leaves out missing optional segments', () => {
    expect(url('posts.comments', { post: 3 })).toBe('/posts/3/comments')
    expect(url('users.tab', { user: 2, tab: 'settings' })).toBe('/users/2/settings')
  })

  test('extra named values become the query string, PHP style', () => {
    expect(url('posts.index', { page: 2, filter: { tags: ['a', 'b'] }, draft: true })).toBe('/posts?page=2&filter%5Btags%5D%5B0%5D=a&filter%5Btags%5D%5B1%5D=b&draft=1')
  })

  test('encodes parameter values', () => {
    expect(url('posts.show', { post: 'a b/c' })).toBe('/posts/a%20b%2Fc')
  })

  test('absolute URLs use the page origin', () => {
    ;(globalThis as { location?: unknown }).location = { origin: 'https://blog.test', pathname: '/', search: '', href: 'https://blog.test/' }
    expect(url('posts.show', { post: 1 }, true)).toBe('https://blog.test/posts/1')
  })

  test('unknown names and missing parameters throw with Laravel messages', () => {
    expect(() => url('nope')).toThrow(new RouteError('Route [nope] not defined.'))
    expect(() => url('posts.comments')).toThrow('Missing required parameter for [Route: posts.comments] [URI: posts/{post}/comments/{comment?}] [Missing parameter: post].')
  })
})

describe('current route', () => {
  const at = (pathname: string) => {
    ;(globalThis as { location?: unknown }).location = { origin: 'https://blog.test', pathname, search: '', href: `https://blog.test${pathname}` }
  }

  test('matches the GET route for the browser path', () => {
    at('/posts/12')
    expect(currentRoute()).toBe('posts.show')
    at('/posts/12/comments')
    expect(currentRoute()).toBe('posts.comments')
    at('/')
    expect(currentRoute()).toBe('home')
    at('/nowhere/at/all')
    expect(currentRoute()).toBeUndefined()
  })

  test('isCurrentRoute() takes names and wildcards', () => {
    at('/posts')
    expect(isCurrentRoute('posts.*')).toBe(true)
    expect(isCurrentRoute('users.*', 'home')).toBe(false)
  })

  test('there is no current route during SSR (no location)', () => {
    expect(currentRoute()).toBeUndefined()
  })

  test('hasRoute()', () => {
    expect(hasRoute('posts.show')).toBe(true)
    expect(hasRoute('posts.edit')).toBe(false)
  })
})
