import type { CursorPaginator, LengthAwarePaginator, Paginator } from '@orieljs/framework'
import { Component, Pagination, WithPagination, type Paginated } from '@orieljs/live'
import { expectTypeOf, test } from 'vitest'

class Posts extends WithPagination(Component) {
  search = ''

  render() {
    return ''
  }
}

abstract class Admin extends Component {
  readonly area = 'admin'
}

class AdminPosts extends WithPagination(Admin) {
  render() {
    return ''
  }
}

test('a WithPagination component has the page, the actions and its base class', () => {
  expectTypeOf<Posts>().toMatchTypeOf<Component>()
  expectTypeOf<Posts>().toMatchTypeOf<Paginated>()
  expectTypeOf<Posts['page']>().toEqualTypeOf<number>()
  expectTypeOf<Posts['search']>().toEqualTypeOf<string>()
  expectTypeOf<Posts['nextPage']>().toEqualTypeOf<() => Promise<void>>()
  expectTypeOf<Posts['gotoPage']>().toEqualTypeOf<(page: number | string) => Promise<void>>()
  expectTypeOf<AdminPosts['area']>().toEqualTypeOf<'admin'>()
  expectTypeOf<AdminPosts['resetPage']>().toEqualTypeOf<() => Promise<void>>()
})

test('it still needs render(), and only takes Live components', () => {
  // @ts-expect-error Non-abstract class 'NoRender' does not implement inherited abstract member 'render'
  class NoRender extends WithPagination(Component) {}
  void NoRender
  // @ts-expect-error A plain class is not a Live component
  WithPagination(class Plain {})
})

test('<Pagination> takes paginate() and simplePaginate() results, not cursorPaginate()', () => {
  expectTypeOf(Pagination).parameter(0).toHaveProperty('paginator')
  expectTypeOf<LengthAwarePaginator<{ id: number }>>().toMatchTypeOf<Parameters<typeof Pagination>[0]['paginator']>()
  expectTypeOf<Paginator<{ id: number }>>().toMatchTypeOf<Parameters<typeof Pagination>[0]['paginator']>()
  expectTypeOf<CursorPaginator<{ id: number }>>().not.toMatchTypeOf<Parameters<typeof Pagination>[0]['paginator']>()
})

test('<Pagination> takes its button classes as strings', () => {
  const paginator = {} as LengthAwarePaginator<unknown>
  expectTypeOf(Pagination).toBeCallableWith({ paginator, buttonClass: 'pager', currentClass: 'pager is-current' })
  // @ts-expect-error a class is a string
  Pagination({ paginator, buttonClass: 1 })
})
