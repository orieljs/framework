import type { ModelInstance, ModelStatic, QueryBuilder as QueryBuilderContract } from '@orieljs/contracts'
import { Model, type Builder, type EloquentCollection, type ModelBuilder } from '@orieljs/database'
import { expectTypeOf, test } from 'vitest'

class Post extends Model {
  declare title: string
  static scopePublished(query: Builder<Post>) {
    return query.whereNotNull('published_at')
  }
  static scopeOfType(query: Builder<Post>, type: string, strict?: boolean) {
    return query.where('type', strict ? '=' : 'like', type)
  }
}

test('statics return typed builders and models', () => {
  expectTypeOf(Post.query()).toEqualTypeOf<ModelBuilder<typeof Post>>()
  expectTypeOf(Post.find(1)).toEqualTypeOf<Promise<Post | undefined>>()
  expectTypeOf(Post.find([1, 2])).toEqualTypeOf<Promise<EloquentCollection<Post>>>()
  expectTypeOf(Post.query().find([1])).toEqualTypeOf<Promise<EloquentCollection<Post>>>()
  expectTypeOf(Post.findOrFail(1)).toEqualTypeOf<Promise<Post>>()
  expectTypeOf(Post.findOrFail([1, 2])).toEqualTypeOf<Promise<EloquentCollection<Post>>>()
  expectTypeOf(Post.create({ title: 'x' })).toEqualTypeOf<Promise<Post>>()
  expectTypeOf(Post.where('title', 'x').get()).toEqualTypeOf<Promise<EloquentCollection<Post>>>()
})

test('local scopes are builder methods with their own parameters', () => {
  const query = Post.query().published().ofType('news', true).where('title', 'x')
  expectTypeOf(query).toEqualTypeOf<ModelBuilder<typeof Post>>()
  expectTypeOf(query.first()).toEqualTypeOf<Promise<Post | undefined>>()
  // @ts-expect-error ofType needs its type argument
  Post.query().ofType()
})

test('models satisfy the contracts other components rely on', () => {
  expectTypeOf<Post>().toMatchTypeOf<ModelInstance>()
  expectTypeOf(Post.query()).toMatchTypeOf<QueryBuilderContract<Post>>()
  // ModelStatic with its default parameter: statics are typed through a generic `this`, which TypeScript can't
  // infer when checking against ModelStatic<Post> (it falls back to typeof Model).
  expectTypeOf(Post.find(new Post().getKey())).toEqualTypeOf<Promise<Post | undefined>>()
  const statics: ModelStatic = Post
  void statics
})

declare const untyped: unknown
declare const maybe: string | undefined
declare const ids: number[]
declare const loaded: EloquentCollection<Post>

test('find(id: unknown) is a model or a collection, as it is at run time for an array', () => {
  expectTypeOf(Post.find(untyped)).toEqualTypeOf<Promise<Post | EloquentCollection<Post> | undefined>>()
  expectTypeOf(Post.query().find(untyped)).toEqualTypeOf<Promise<Post | EloquentCollection<Post> | undefined>>()
  expectTypeOf(Post.findOrFail(untyped)).toEqualTypeOf<Promise<Post | EloquentCollection<Post>>>()
  expectTypeOf(Post.query().findOrFail(untyped)).toEqualTypeOf<Promise<Post | EloquentCollection<Post>>>()
  expectTypeOf(Post.query().findOr(untyped, () => 'none' as const)).toEqualTypeOf<Promise<Post | EloquentCollection<Post> | 'none'>>()
  expectTypeOf(loaded.find(untyped)).toEqualTypeOf<Post | EloquentCollection<Post> | undefined>()
})

test('a key of a known type keeps its result', () => {
  expectTypeOf(Post.find('1')).toEqualTypeOf<Promise<Post | undefined>>()
  expectTypeOf(Post.find(1n)).toEqualTypeOf<Promise<Post | undefined>>()
  expectTypeOf(Post.find(maybe)).toEqualTypeOf<Promise<Post | undefined>>()
  expectTypeOf(Post.find(ids)).toEqualTypeOf<Promise<EloquentCollection<Post>>>()
  expectTypeOf(Post.findOrFail(maybe)).toEqualTypeOf<Promise<Post>>()
  expectTypeOf(Post.query().findOr(maybe, () => null)).toEqualTypeOf<Promise<Post | null>>()
  expectTypeOf(loaded.find(maybe)).toEqualTypeOf<Post | undefined>()
  expectTypeOf(loaded.find(new Post())).toEqualTypeOf<Post | undefined>()
  expectTypeOf(loaded.find([1, 2])).toEqualTypeOf<EloquentCollection<Post>>()
  const statics: ModelStatic = Post
  void statics
})
