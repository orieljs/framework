import { Container } from '@orieljs/container'
import { NotFoundHttpError, RouteDefinition } from '@orieljs/routing'
import { afterEach, describe, expect, test } from 'vitest'
import { makeRouterApp, send } from './support'

afterEach(() => Container.setInstance(undefined))

const route = (uri: string) => new RouteDefinition(['GET', 'HEAD'], uri, () => 'ok')

describe("Laravel's regular-expression constraints", () => {
  test('whereNumber(): digits only', () => {
    const r = route('users/{id}').whereNumber('id')
    expect(r.match('/users/42')).toEqual({ id: '42' })
    expect(r.match('/users/4a')).toBeUndefined()
    expect(r.match('/users/-4')).toBeUndefined()
    expect(r.wheres()).toEqual({ id: '[0-9]+' })
  })

  test('whereAlpha() and whereAlphaNumeric(): ASCII letters, and letters or digits', () => {
    const alpha = route('tags/{name}').whereAlpha('name')
    expect(alpha.match('/tags/Routing')).toEqual({ name: 'Routing' })
    expect(alpha.match('/tags/route2')).toBeUndefined()
    const alnum = route('codes/{code}').whereAlphaNumeric('code')
    expect(alnum.match('/codes/Ab12')).toEqual({ code: 'Ab12' })
    expect(alnum.match('/codes/ab-12')).toBeUndefined()
    expect(alnum.match('/codes/caf%C3%A9')).toBeUndefined()
  })

  test('whereUuid(): five groups of hex digits, either case', () => {
    const r = route('notifications/{notification}').whereUuid('notification')
    expect(r.match('/notifications/a0a2a2d2-0b87-4a18-83f2-2529882be2de')).toEqual({ notification: 'a0a2a2d2-0b87-4a18-83f2-2529882be2de' })
    expect(r.match('/notifications/A0A2A2D2-0B87-4A18-83F2-2529882BE2DE')).toBeDefined()
    expect(r.match('/notifications/not-a-uuid')).toBeUndefined()
    expect(r.match('/notifications/a0a2a2d2-0b87-4a18-83f2-2529882be2de0')).toBeUndefined()
  })

  test('whereUlid(): 26 Crockford characters, the first at most 7', () => {
    const r = route('tickets/{ticket}').whereUlid('ticket')
    expect(r.match('/tickets/01ARZ3NDEKTSV4RRFFQ69G5FAV')).toEqual({ ticket: '01ARZ3NDEKTSV4RRFFQ69G5FAV' })
    expect(r.match('/tickets/01arz3ndektsv4rrffq69g5fav')).toBeDefined()
    expect(r.match('/tickets/81ARZ3NDEKTSV4RRFFQ69G5FAV')).toBeUndefined()
    expect(r.match('/tickets/01ARZ3NDEKTSV4RRFFQ69G5FAI')).toBeUndefined()
    expect(r.match('/tickets/01ARZ3NDEKTSV4RRFFQ69G5FA')).toBeUndefined()
  })

  test('whereIn(): one of the values, matched literally', () => {
    const r = route('categories/{category}').whereIn('category', ['movie', 'song', 'c++'])
    expect(r.match('/categories/movie')).toEqual({ category: 'movie' })
    expect(r.match('/categories/c++')).toEqual({ category: 'c++' })
    expect(r.match('/categories/cc')).toBeUndefined()
    expect(r.match('/categories/movies')).toBeUndefined()
    expect(route('pages/{page}').whereIn('page', [1, 2]).match('/pages/2')).toEqual({ page: '2' })
  })

  test('whereIn() with no values throws when the route is defined, naming the parameter', () => {
    expect(() => route('categories/{category}').whereIn('category', [])).toThrow(
      new Error('Routing requirement for "category" cannot be empty.'),
    )
    expect(() => route('{year}/{slug}').whereIn(['year', 'slug'], [])).toThrow(
      new Error('Routing requirement for "year" cannot be empty.'),
    )
  })

  test('each takes one parameter name or several, and returns the route for chaining', () => {
    const r = route('posts/{post}/comments/{comment}').whereNumber(['post', 'comment']).name('comments.show')
    expect(r).toBeInstanceOf(RouteDefinition)
    expect(r.getName()).toBe('comments.show')
    expect(r.wheres()).toEqual({ post: '[0-9]+', comment: '[0-9]+' })
    expect(r.match('/posts/1/comments/2')).toEqual({ post: '1', comment: '2' })
    expect(r.match('/posts/1/comments/x')).toBeUndefined()
    const mixed = route('{year}/{slug}').whereNumber('year').whereAlpha('slug')
    expect(mixed.wheres()).toEqual({ year: '[0-9]+', slug: '[a-zA-Z]+' })
  })
})

describe('through the router', () => {
  test('a URL that fails the constraint is a 404, or falls through to the next route', async () => {
    const { app, router } = await makeRouterApp()
    router.get('/notifications/{notification}', (id: string) => `notification ${id}`).whereUuid('notification')
    router.get('/users/{id}', () => 'by id').whereNumber('id')
    router.get('/users/{name}', () => 'by name')
    const uuid = '0199d0a8-6f6b-7c4e-9a52-3e1f7d9c2b10'
    expect(await (await send(app, router, 'GET', `/notifications/${uuid}`)).text()).toBe(`notification ${uuid}`)
    await expect(send(app, router, 'GET', '/notifications/not-a-uuid')).rejects.toBeInstanceOf(NotFoundHttpError)
    expect(await (await send(app, router, 'GET', '/users/12')).text()).toBe('by id')
    expect(await (await send(app, router, 'GET', '/users/ann')).text()).toBe('by name')
  })
})
