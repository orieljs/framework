import type { Collection } from '@orieljs/collections'
import type { CursorPaginator, EloquentCollection, LengthAwarePaginator, Model, Paginator } from '@orieljs/database'
import { expectTypeOf, test } from 'vitest'

interface Post extends Model {
  title: string
}

declare const pages: LengthAwarePaginator<Post>
declare const simple: Paginator<Post>
declare const cursor: CursorPaginator<Post>

test('through() returns the same kind of paginator, of what the callback returns', () => {
  const mapped = pages.through((post, index) => ({ title: post.title, index }))
  expectTypeOf(mapped).toEqualTypeOf<LengthAwarePaginator<{ title: string; index: number }>>()
  expectTypeOf(mapped.items()).toEqualTypeOf<Array<{ title: string; index: number }>>()
  expectTypeOf(mapped.total()).toEqualTypeOf<number>()
  expectTypeOf(simple.through((post) => post.title)).toEqualTypeOf<Paginator<string>>()
  expectTypeOf(cursor.through((post) => post.title)).toEqualTypeOf<CursorPaginator<string>>()
})

test('the callback gets the item and its index', () => {
  pages.through((post, index) => {
    expectTypeOf(post).toEqualTypeOf<Post>()
    expectTypeOf(index).toEqualTypeOf<number>()
    return post
  })
})

declare const rows: LengthAwarePaginator<{ id: number }>

test("getCollection() is the models' Eloquent collection, a Collection for rows and after through()", () => {
  expectTypeOf(pages.getCollection()).toEqualTypeOf<EloquentCollection<Post>>()
  expectTypeOf(cursor.getCollection()).toEqualTypeOf<EloquentCollection<Post>>()
  expectTypeOf(pages.through((post) => post.title).getCollection()).toEqualTypeOf<Collection<string>>()
  expectTypeOf(rows.getCollection()).toEqualTypeOf<Collection<{ id: number }>>()
  expectTypeOf(pages.items()).toEqualTypeOf<Post[]>()
})
