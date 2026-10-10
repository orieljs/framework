import { HttpRequest, PaginationState } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { AbstractPaginator, LengthAwarePaginator, Paginator, usePaginationResolvers } from '@orieljs/database'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

beforeEach(() => usePaginationResolvers())
afterEach(() => {
  AbstractPaginator.resetResolvers()
  Container.setInstance(undefined)
})

/** The request the resolvers read: here Live's update endpoint, asking for ?page=2&comments=4. */
function updateRequest(): HttpRequest {
  const query: Record<string, string> = { page: '2', comments: '4' }
  return {
    url: () => 'http://localhost/oriel/live/update',
    input: (key: string) => query[key],
    query: () => ({ ...query }),
  } as unknown as HttpRequest
}

/** A request scope of `app` with the update request bound, plus `state` when given. */
function scope(app: Container, state?: PaginationState): Container {
  const child = app.createScope()
  child.instance(HttpRequest, updateRequest())
  if (state !== undefined) child.instance(PaginationState, state)
  return child
}

/** What Live's state answers while a component on /admin/posts renders page 3. */
const onPageThree: PaginationState = {
  currentPage: (pageName) => (pageName === 'page' ? 3 : undefined),
  currentPath: () => 'http://localhost/admin/posts',
}

describe('usePaginationResolvers() and PaginationState', () => {
  test("a bound PaginationState decides the page and the links' path", () => {
    const page = scope(new Container(), onPageThree).run(() => new LengthAwarePaginator(['a'], 50, 10))
    expect(page.currentPage()).toBe(3)
    expect(page.path()).toBe('http://localhost/admin/posts')
    expect([page.previousPageUrl(), page.nextPageUrl()]).toEqual(['http://localhost/admin/posts?page=2', 'http://localhost/admin/posts?page=4'])
    const simple = scope(new Container(), onPageThree).run(() => new Paginator(['a'], 10))
    expect([simple.currentPage(), simple.path()]).toEqual([3, 'http://localhost/admin/posts'])
  })

  test('undefined from a method leaves that one to the request', () => {
    const comments = scope(new Container(), onPageThree).run(() => new LengthAwarePaginator([], 50, 10, undefined, { pageName: 'comments' }))
    expect([comments.currentPage(), comments.path()]).toEqual([4, 'http://localhost/admin/posts'])
    const pathless: PaginationState = { currentPage: () => 5, currentPath: () => undefined }
    const page = scope(new Container(), pathless).run(() => new LengthAwarePaginator([], 50, 10))
    expect([page.currentPage(), page.path()]).toEqual([5, 'http://localhost/oriel/live/update'])
  })

  test('a page the state gives that is not a page number is page 1, never the request\'s', () => {
    for (const bad of [0, -2, 1.5, Number.NaN]) {
      const state: PaginationState = { currentPage: () => bad, currentPath: () => undefined }
      expect(scope(new Container(), state).run(() => new LengthAwarePaginator([], 50, 10).currentPage())).toBe(1)
    }
  })

  test('unbound, the request decides, as before', () => {
    const page = scope(new Container()).run(() => new LengthAwarePaginator([], 50, 10))
    expect([page.currentPage(), page.path()]).toEqual([2, 'http://localhost/oriel/live/update'])
  })

  test('a binding on the application is read in every scope; a scoped one outside a scope is ignored', () => {
    const app = new Container()
    app.instance(PaginationState, onPageThree)
    expect(scope(app).run(() => new LengthAwarePaginator([], 50, 10).currentPage())).toBe(3)

    const scoped = new Container()
    scoped.scoped(PaginationState, () => onPageThree)
    Container.setInstance(scoped)
    const outside = new LengthAwarePaginator([], 50, 10)
    expect([outside.currentPage(), outside.path()]).toEqual([1, '/'])
    expect(scope(scoped).run(() => new LengthAwarePaginator([], 50, 10).currentPage())).toBe(3)
  })

  test('a PaginationState that fails to build throws, rather than leaving the page to the request', () => {
    const broken = new TypeError('broken')
    const app = new Container()
    app.bind(PaginationState, () => {
      throw broken
    })
    expect(() => scope(app).run(() => new LengthAwarePaginator([], 50, 10))).toThrow(broken)
  })

  test('paginate() asks the state each time it runs', () => {
    let current = 1
    const state: PaginationState = { currentPage: () => current, currentPath: () => undefined }
    const request = scope(new Container(), state)
    const pages = [1, 2, 7].map((page) => {
      current = page
      return request.run(() => new LengthAwarePaginator([], 100, 10).currentPage())
    })
    expect(pages).toEqual([1, 2, 7])
  })
})
