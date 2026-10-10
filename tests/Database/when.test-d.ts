import { type Builder, Model, type ModelBuilder, type QueryBuilder } from '@orieljs/database'
import { expectTypeOf, test } from 'vitest'

class Post extends Model {
  static scopePublished(query: Builder<Post>) {
    return query.whereNotNull('published_at')
  }
}

declare const term: string | undefined
declare const query: QueryBuilder

test("when()'s callback gets the value without its falsy members, otherwise() gets it as given", () => {
  query.when(term, (_query, value) => expectTypeOf(value).toEqualTypeOf<string>(), (_query, value) => expectTypeOf(value).toEqualTypeOf<string | undefined>())
  query.unless(term, (_query, value) => expectTypeOf(value).toEqualTypeOf<string | undefined>(), (_query, value) => expectTypeOf(value).toEqualTypeOf<string>())
})

test('a function value is called with the query, and its result is the value', () => {
  query.when((q) => {
    expectTypeOf(q).toEqualTypeOf<QueryBuilder>()
    return q.wheres.length
  }, (_query, count) => expectTypeOf(count).toEqualTypeOf<number>())
})

test('both return the query they were called on', () => {
  expectTypeOf(query.when(term, () => 'ignored')).toEqualTypeOf<QueryBuilder>()
  expectTypeOf(Post.query().unless(term, (q) => q.published())).toEqualTypeOf<ModelBuilder<typeof Post>>()
})

test("Model.when() and Model.unless() hand the callback the model's builder, scopes included", () => {
  expectTypeOf(Post.when(term, (q) => q.published())).toEqualTypeOf<ModelBuilder<typeof Post>>()
  Post.when(term, (q) => expectTypeOf(q).toEqualTypeOf<ModelBuilder<typeof Post>>())
  expectTypeOf(Post.unless(term, (q) => q.published())).toEqualTypeOf<ModelBuilder<typeof Post>>()
  // @ts-expect-error the callback is required
  Post.when(term)
})
