import type { Collection } from '@orieljs/collections'
import { Model, type EloquentCollection, type LoadedLeaf, type WithLoaded } from '@orieljs/database'
import { expectTypeOf, test } from 'vitest'

class TypedComment extends Model {
  declare body: string
}

class TypedPost extends Model {
  declare id: number
  declare title: string

  comments() {
    return this.hasMany(TypedComment)
  }
}

test('queries, relations and the collection methods are typed with the Eloquent collection', async () => {
  const posts = await TypedPost.query().get()
  expectTypeOf(posts).toEqualTypeOf<EloquentCollection<TypedPost>>()
  expectTypeOf(await TypedPost.all()).toEqualTypeOf<EloquentCollection<TypedPost>>()
  expectTypeOf(await TypedPost.findMany([1])).toEqualTypeOf<EloquentCollection<TypedPost>>()
  expectTypeOf(await TypedPost.findOrFail([1])).toEqualTypeOf<EloquentCollection<TypedPost>>()
  expectTypeOf(posts.first()!.getRelation('comments')).toEqualTypeOf<EloquentCollection<TypedComment>>()
  expectTypeOf(await posts.first()!.comments().get()).toEqualTypeOf<EloquentCollection<TypedComment>>()
  expectTypeOf(posts.filter((post) => post.id > 1)).toEqualTypeOf<EloquentCollection<TypedPost>>()
  expectTypeOf(posts.find(1)).toEqualTypeOf<TypedPost | undefined>()
  expectTypeOf(posts.find([1, 2])).toEqualTypeOf<EloquentCollection<TypedPost>>()
  // load() types what it loads: the collection's models carry `comments` (see loaded-relations.test-d.ts).
  expectTypeOf((await posts.load('comments')).first()).toEqualTypeOf<WithLoaded<TypedPost, { comments: LoadedLeaf }> | undefined>()
  expectTypeOf(await posts.fresh()).toEqualTypeOf<EloquentCollection<TypedPost>>()
  expectTypeOf(posts.modelKeys()).toEqualTypeOf<unknown[]>()
  expectTypeOf(posts.map((post) => post.title)).toEqualTypeOf<Collection<string>>()
  expectTypeOf(posts.toBase()).toEqualTypeOf<Collection<TypedPost>>()
  await TypedPost.chunk(10, (chunk) => {
    expectTypeOf(chunk).toEqualTypeOf<EloquentCollection<TypedPost>>()
  })
})
