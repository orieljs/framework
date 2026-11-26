import { EloquentCollection, Model, type Builder, type CursorPaginator, type LengthAwarePaginator, type ModelBuilder, type LoadedLeaf, type Paginator, type WithLoaded } from '@orieljs/database'
import { expectTypeOf, test } from 'vitest'

class LoadedUser extends Model {
  declare id: number
  declare name: string

  posts() {
    return this.hasMany(LoadedPost)
  }
}

class LoadedComment extends Model {
  declare body: string

  author() {
    return this.belongsTo(LoadedUser)
  }
}

class LoadedPost extends Model {
  declare id: number
  declare title: string

  user() {
    return this.belongsTo(LoadedUser)
  }

  comments() {
    return this.hasMany(LoadedComment)
  }

  static scopePublished(query: Builder<LoadedPost>) {
    return query.whereNotNull('published_at')
  }
}

class PostCollection<M extends Model = Model> extends EloquentCollection<M> {
  titles(): string[] {
    return []
  }
}

type WithUser = WithLoaded<LoadedPost, { user: LoadedLeaf }>
declare const user: LoadedUser
declare const name: string
declare const listed: PostCollection<LoadedPost>

test('with() types the results with what it loads', async () => {
  for (const query of [LoadedPost.with('user'), LoadedPost.query().with('user')]) {
    expectTypeOf(query.get()).resolves.toEqualTypeOf<EloquentCollection<WithUser>>()
    expectTypeOf(query.first()).resolves.toEqualTypeOf<WithUser | undefined>()
    expectTypeOf(query.firstOrFail()).resolves.toEqualTypeOf<WithUser>()
    expectTypeOf(query.find(1)).resolves.toEqualTypeOf<WithUser | undefined>()
    expectTypeOf(query.paginate()).resolves.toEqualTypeOf<LengthAwarePaginator<WithUser>>()
    expectTypeOf(query.simplePaginate()).resolves.toEqualTypeOf<Paginator<WithUser>>()
    expectTypeOf(query.cursorPaginate()).resolves.toEqualTypeOf<CursorPaginator<WithUser>>()
    await query.chunk(10, (chunk) => {
      expectTypeOf(chunk).toEqualTypeOf<EloquentCollection<WithUser>>()
    })
  }
  expectTypeOf(user.posts().with('user').get()).resolves.toEqualTypeOf<EloquentCollection<WithUser>>()
})

test('chained with() calls add up', async () => {
  const post = await LoadedPost.with('user').with('comments').firstOrFail()
  expectTypeOf(post.$loaded).toEqualTypeOf<{ user: LoadedLeaf } & { comments: LoadedLeaf } | undefined>()
})

test('dotted paths nest, and name:cols records the columns', async () => {
  const post = await LoadedPost.with('comments.author', 'user:id,name').firstOrFail()
  expectTypeOf(post.$loaded).toEqualTypeOf<{ comments: { author: LoadedLeaf }; user: { $columns: 'id' | 'name' } } | undefined>()
  const object = await LoadedPost.with({ comments: (query) => query.latest() }).firstOrFail()
  expectTypeOf(object.$loaded).toEqualTypeOf<{ comments: LoadedLeaf } | undefined>()
})

test('a with() of a string variable adds nothing', () => {
  expectTypeOf(LoadedPost.with(name).get()).resolves.toEqualTypeOf<EloquentCollection<LoadedPost>>()
})

test('post.load() and posts.load() return the loaded type', async () => {
  const post = new LoadedPost()
  expectTypeOf(post.load('user')).resolves.toEqualTypeOf<WithUser>()
  expectTypeOf(post.loadMissing('user')).resolves.toEqualTypeOf<WithUser>()
  const posts = await LoadedPost.all()
  expectTypeOf((await posts.load('user')).first()).toEqualTypeOf<WithUser | undefined>()
})

test('a scope after with() keeps the relations', () => {
  expectTypeOf(LoadedPost.with('user').published().get()).resolves.toEqualTypeOf<EloquentCollection<WithUser>>()
})

test("a relation's create() after with() still typechecks", () => {
  expectTypeOf(user.posts().with('user').create({ title: 'x' })).resolves.toMatchTypeOf<LoadedPost>()
})

test('a builder from with() is assignable to ModelBuilder<typeof LoadedPost>', () => {
  const builder: ModelBuilder<typeof LoadedPost> = LoadedPost.with('user')
  const other: ModelBuilder<typeof LoadedPost> = LoadedPost.query().with('user')
  void [builder, other]
})

test('a custom collection keeps its own methods after load()', async () => {
  const loaded = await listed.load('user')
  expectTypeOf(loaded.titles()).toEqualTypeOf<string[]>()
  expectTypeOf(loaded.first()).toEqualTypeOf<WithUser | undefined>()
})
