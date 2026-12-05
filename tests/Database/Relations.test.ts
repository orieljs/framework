import { Collection } from '@orieljs/collections'
import { EloquentCollection as EloquentCollectionClass, loadRelations, Model, RelationNotFoundError, RelationNotLoadedError, type Builder, type EloquentCollection } from '@orieljs/database'
import { afterAll, beforeAll, beforeEach, expect, expectTypeOf, test } from 'vitest'
import { describeEachDriver } from './support/drivers'
import { useDatabase, type TestDatabase } from './support/models'

class User extends Model {
  declare id: number
  declare name: string
  protected override table = 'rel_users'
  protected override fillable = ['name']
  profile() {
    return this.hasOne(Profile)
  }
  posts() {
    return this.hasMany(Post)
  }
}

class Profile extends Model {
  declare id: number
  declare user_id: number
  declare bio: string
  protected override table = 'rel_profiles'
  protected override fillable = ['bio', 'user_id']
  user() {
    return this.belongsTo(User)
  }
}

class Post extends Model {
  declare id: number
  declare user_id: number | null
  declare title: string
  declare published: boolean
  protected override table = 'rel_posts'
  protected override fillable = ['title', 'user_id', 'published']
  protected override casts = { published: 'boolean' } as const
  author() {
    return this.belongsTo(User, 'user_id', 'id', 'author')
  }
  comments() {
    return this.hasMany(Comment)
  }
  approvedComments() {
    return this.hasMany(Comment).where('approved', true)
  }
  static scopePublished(query: Builder<Post>) {
    return query.where('published', true)
  }
}

class Comment extends Model {
  declare id: number
  declare post_id: number
  declare user_id: number
  declare body: string
  protected override table = 'rel_comments'
  protected override fillable = ['body', 'user_id', 'post_id', 'approved']
  protected override softDeletes = true
  post() {
    return this.belongsTo(Post)
  }
  author() {
    return this.belongsTo(User, 'user_id')
  }
  summary(): string {
    return this.body.slice(0, 10)
  }
}

/** A comment whose author() narrows the parent's relation through super. */
class NarrowedComment extends Comment {
  override author() {
    return super.author().where('name', '!=', '')
  }
}

/** Comments that always load their post, and posts that always count their comments. */
class EagerComment extends Comment {
  protected override with = ['post']
}
class CountedPost extends Post {
  protected override withCount = ['comments']
  override comments() {
    return this.hasMany(Comment, 'post_id')
  }
}
class Reader extends User {
  eagerComments() {
    return this.hasMany(EagerComment, 'user_id')
  }
  countedPosts() {
    return this.hasMany(CountedPost, 'user_id')
  }
}

/** A self-referencing default count must not recurse while building queries. */
class Thread extends Post {
  protected override withCount = ['replies']
  replies() {
    return this.hasMany(Thread, 'user_id')
  }
}

/** Two models whose default counts reach each other. */
class LoopPost extends Post {
  protected override withCount = ['loopComments']
  loopComments() {
    return this.hasMany(LoopComment, 'post_id')
  }
}
class LoopComment extends Comment {
  protected override withCount = ['loopPost']
  loopPost() {
    return this.belongsTo(LoopPost, 'post_id')
  }
}

describeEachDriver('relations', (driver, config) => {
  let t: TestDatabase
  const tables = ['rel_comments', 'rel_posts', 'rel_profiles', 'rel_users']

  beforeAll(async () => {
    t = useDatabase(driver, config())
    for (const table of tables) await t.schema.dropIfExists(table)
    await t.schema.create('rel_users', (table) => {
      table.id()
      table.string('name')
      table.timestamps()
    })
    await t.schema.create('rel_profiles', (table) => {
      table.id()
      table.unsignedBigInteger('user_id')
      table.string('bio')
      table.timestamps()
    })
    await t.schema.create('rel_posts', (table) => {
      table.id()
      table.unsignedBigInteger('user_id').nullable()
      table.string('title')
      table.boolean('published').default(false)
      table.timestamps()
    })
    await t.schema.create('rel_comments', (table) => {
      table.id()
      table.unsignedBigInteger('post_id')
      table.unsignedBigInteger('user_id').default(0)
      table.string('body')
      table.boolean('approved').default(false)
      table.timestamps()
      table.softDeletes()
    })
  })
  afterAll(async () => {
    for (const table of tables) await t.schema.dropIfExists(table)
    await t.close()
  })

  let taylor: User
  let abigail: User
  let first: Post
  let second: Post
  let orphan: Post

  beforeEach(async () => {
    for (const table of tables) await t.db.table(table).truncate()
    taylor = await User.create({ name: 'Taylor' })
    abigail = await User.create({ name: 'Abigail' })
    await Profile.create({ user_id: taylor.id, bio: 'Creator' })
    first = await taylor.posts().create({ title: 'First', published: true })
    second = await taylor.posts().create({ title: 'Second' })
    orphan = await Post.create({ title: 'Orphan' })
    await first.comments().create({ body: 'Nice', user_id: abigail.id, approved: true })
    await first.comments().create({ body: 'Meh', user_id: taylor.id })
    const removed = await first.comments().create({ body: 'Spam', user_id: abigail.id, approved: true })
    await removed.delete()
    t.queries()
  })

  test('a relation is a constrained query of the related model', async () => {
    expect((await taylor.posts().orderBy('id').get()).all().map((post) => post.title)).toEqual(['First', 'Second'])
    expect(await taylor.posts().count()).toBe(2)
    expect((await taylor.posts().where('title', 'Second').first())?.id).toBe(second.id)
    expect(await taylor.posts().published().count()).toBe(1)
    expect((await first.author().first())?.name).toBe('Taylor')
    expect((await taylor.profile().getResults())?.bio).toBe('Creator')
    expect(await abigail.profile().getResults()).toBeNull()
    expect(await orphan.author().getResults()).toBeNull()
    expect((await first.comments().getResults()).count()).toBe(2)
    expect(await first.approvedComments().count()).toBe(1)
  })

  test('creating through a relation sets the foreign key', async () => {
    const post = await abigail.posts().create({ title: 'Mine' })
    expect(post.user_id).toBe(abigail.id)
    const draft = abigail.posts().make({ title: 'Draft' })
    expect(draft.exists).toBe(false)
    expect(draft.user_id).toBe(abigail.id)
    await abigail.posts().save(Post.make({ title: 'Saved' }))
    await abigail.posts().createMany([{ title: 'A' }, { title: 'B' }])
    expect(await abigail.posts().count()).toBe(4)
    // firstOrCreate through a relation looks only at the parent's rows.
    expect((await abigail.posts().firstOrCreate({ title: 'First' })).id).not.toBe(first.id)
  })

  test("a relation's createMany() returns an Eloquent collection", async () => {
    const created = await abigail.posts().createMany([{ title: 'C' }, { title: 'D' }])
    expect(created).toBeInstanceOf(EloquentCollectionClass)
    expect(created.map((post) => post.title).all()).toEqual(['C', 'D'])
    expectTypeOf(created).toEqualTypeOf<EloquentCollection<Post>>()
  })

  test('associate() and dissociate() set the foreign key and the loaded relation', async () => {
    orphan.author().associate(abigail)
    expect(orphan.user_id).toBe(abigail.id)
    expect(orphan.getRelation('author')?.name).toBe('Abigail')
    await orphan.save()
    expect((await orphan.author().first())?.id).toBe(abigail.id)
    orphan.author().dissociate()
    expect(orphan.user_id).toBeNull()
    expect(orphan.getRelation('author')).toBeNull()
  })

  test('with() eager loads one query per relation (Review Focus #2)', async () => {
    const posts = await Post.with('author', 'comments').orderBy('id').get()
    expect(t.queries()).toHaveLength(3)
    const [a, b, c] = posts.all()
    expect(a!.getRelation('author')?.name).toBe('Taylor')
    expect(a!.getRelation('comments').all().map((comment) => comment.body)).toEqual(['Nice', 'Meh'])
    expect(b!.getRelation('comments').count()).toBe(0)
    expect(c!.getRelation('author')).toBeNull()
    expectTypeOf(a!.getRelation('author')).toEqualTypeOf<User | null>()
    expectTypeOf(a!.getRelation('comments')).toEqualTypeOf<EloquentCollection<Comment>>()

    const users = await User.with('profile').orderBy('id').get()
    expect(users.all().map((user) => user.getRelation('profile')?.bio ?? null)).toEqual(['Creator', null])
  })

  test('eager matching compares keys as strings, so a bigint string matches a number key', () => {
    const relation = Post.query().getRelation('comments')
    const post = new Post().setRawAttributes({ id: 1 }, true)
    relation.match([post], [new Comment().setRawAttributes({ id: 5, post_id: '1' }, true)], 'comments')
    expect(post.getRelation('comments').count()).toBe(1)
  })

  test('nested, constrained and column-limited eager loads', async () => {
    const users = await User.with('posts.comments.author').orderBy('id').get()
    expect(t.queries()).toHaveLength(4)
    const firstPost = users.first()!.getRelation('posts').first()!
    expect(firstPost.getRelation('comments').all().map((comment) => comment.getRelation('author')?.name)).toEqual(['Abigail', 'Taylor'])

    const approved = await Post.with({ comments: (query) => query.where('approved', true) }).whereKey(first.id).firstOrFail()
    expect(approved.getRelation('comments').all().map((comment) => comment.body)).toEqual(['Nice'])

    const slim = await Post.with('author:id,name').whereKey(first.id).firstOrFail()
    expect(Object.keys(slim.getRelation('author')!.getAttributes()).sort()).toEqual(['id', 'name'])
  })

  test('load(), loadMissing(), loadCount(), refresh() and loadRelations()', async () => {
    const post = (await Post.find(first.id))!
    expect(() => post.getRelation('comments')).toThrow(RelationNotLoadedError)
    expect(() => post.getRelation('comments')).toThrow("Relation [comments] is not loaded on model [Post].")
    await post.load('comments')
    expect(post.getRelation('comments').count()).toBe(2)
    t.queries()
    await post.loadMissing('comments', 'author')
    expect(t.queries()).toHaveLength(1)
    await post.loadCount('comments')
    expect(post.getAttribute('comments_count')).toBe(2)
    await first.comments().create({ body: 'Later' })
    await post.refresh()
    expect(post.getRelation('comments').count()).toBe(3)

    const posts = await Post.orderBy('id').get()
    await loadRelations(posts, 'author')
    expect(posts.all().map((p) => p.getRelation('author')?.name ?? null)).toEqual(['Taylor', 'Taylor', null])
    await expect(Post.with('nope').get()).rejects.toThrow(RelationNotFoundError)
  })

  test('withCount() counts through subqueries; trashed related rows are not counted (Review Focus #4)', async () => {
    const posts = await Post.withCount('comments', { 'comments as approved_count': (query) => query.where('approved', true) })
      .orderBy('id')
      .get()
    expect(posts.all().map((post) => [post.getAttribute('comments_count'), post.getAttribute('approved_count')])).toEqual([[2, 1], [0, 0], [0, 0]])
    expect((await Post.withCount('approvedComments').whereKey(first.id).firstOrFail()).getAttribute('approved_comments_count')).toBe(1)
  })

  test('a withCount() constraint with orWhere stays correlated to its parent row', async () => {
    const posts = await Post.withCount({ comments: (query) => query.where('approved', true).orWhere('body', 'Meh') })
      .orderBy('id')
      .get()
    expect(posts.all().map((post) => post.getAttribute('comments_count'))).toEqual([2, 0, 0])
  })

  test("the related model's default with and withCount apply when it is loaded through a relation", async () => {
    const reader = (await Reader.find(abigail.id))!
    const comments = await reader.eagerComments().get()
    expect(comments.first()!.getRelation('post')?.title).toBe('First')

    const posts = await Reader.with('eagerComments').whereKey(abigail.id).get()
    expect(posts.first()!.getRelation('eagerComments').first()!.getRelation('post')?.title).toBe('First')

    const counted = await Reader.with('countedPosts').whereKey(taylor.id).get()
    const counts = counted.first()!.getRelation('countedPosts').all().map((post) => post.getAttribute('comments_count'))
    expect(counts.sort()).toEqual([0, 2])

    expect(Thread.query().toSql()).toContain('replies_count')
    expect(new Thread().replies().toSql()).toContain('replies_count')

    const reader2 = (await Reader.find(taylor.id))!
    expect(await reader2.countedPosts().count()).toBe(2)
    expect((await reader2.countedPosts().pluck('title')).all().sort()).toEqual(['First', 'Second'])

    const loop = await LoopPost.whereKey(first.id).firstOrFail()
    expect(loop.getAttribute('loop_comments_count')).toBe(2)
    const loopComments = await loop.loopComments().get()
    expect(loopComments.all().map((comment) => comment.getAttribute('loop_post_count'))).toEqual([1, 1])
  })

  test('with(), has() and withCount() refuse Model methods that are not relations', async () => {
    const before = await Post.count()
    for (const name of ['save', 'touch', 'delete', 'constructor', 'toString', 'fresh']) {
      await expect(Post.with(name).get()).rejects.toThrow(RelationNotFoundError)
      expect(() => Post.has(name)).toThrow(RelationNotFoundError)
      expect(() => Post.withCount(name)).toThrow(RelationNotFoundError)
    }
    expect(await Post.count()).toBe(before)
  })

  test('has, whereHas, doesntHave and whereDoesntHave (trashed related rows never match)', async () => {
    const titles = async (query: Promise<Collection<Post>>) => (await query).all().map((post) => post.title).sort()
    expect(await titles(Post.has('comments').get())).toEqual(['First'])
    expect(await titles(Post.has('comments', '>=', 3).get())).toEqual([])
    expect(await titles(Post.whereHas('comments', (query) => query.where('body', 'Spam')).get())).toEqual([])
    expect(await titles(Post.whereHas('comments', (query) => query.where('approved', true)).get())).toEqual(['First'])
    expect(await titles(Post.doesntHave('comments').get())).toEqual(['Orphan', 'Second'])
    expect(await titles(Post.whereDoesntHave('author').get())).toEqual(['Orphan'])
    expect(await titles(Post.where('title', 'Second').orWhereHas('comments').get())).toEqual(['First', 'Second'])
    expect((await User.has('posts.comments').get()).all().map((user) => user.name)).toEqual(['Taylor'])
    expect((await User.whereHas('posts', (query) => query.has('comments')).get()).count()).toBe(1)
  })

  test("associate() loads the parent under the relation method's name, with the relation guard on and off", async () => {
    try {
      for (const guard of [true, false]) {
        Model.warnOnRelationPropertyAccess(guard)
        const comment = await first.comments().create({ body: `guard ${String(guard)}`, user_id: taylor.id })
        comment.author().associate(abigail)
        expect(comment.relationLoaded('author')).toBe(true)
        expect(comment.relationLoaded('user')).toBe(false)
        expect(comment.toJSON()).toHaveProperty('author.name', 'Abigail')
        expect(comment.toJSON()).not.toHaveProperty('user')
        await comment.save()
        await expect(comment.refresh()).resolves.toBe(comment)
        expect(comment.getRelation('author')?.name).toBe('Abigail')
      }
    } finally {
      Model.warnOnRelationPropertyAccess(true)
    }
  })

  test("an override that calls super's relation method keeps the method's name", async () => {
    const comment = (await NarrowedComment.find((await first.comments().create({ body: 'narrowed', user_id: taylor.id })).id))!
    comment.author().associate(abigail)
    expect(Object.keys(comment.getRelations())).toEqual(['author'])
  })

  test("a belongsTo() called outside a relation method is named after its class, not a method read before it", async () => {
    const comment = await first.comments().create({ body: 'read first', user_id: taylor.id })
    comment.summary()
    comment.belongsTo(User, 'user_id').associate(abigail)
    expect(Object.keys(comment.getRelations())).toEqual(['user'])
  })

  test('a relation named after its class, or in the fourth argument, keeps that name (guard)', async () => {
    const profile = (await taylor.profile().getResults())!
    profile.user().associate(abigail)
    expect(Object.keys(profile.getRelations())).toEqual(['user'])
    orphan.author().associate(abigail)
    expect(orphan.relationLoaded('author')).toBe(true)
  })

  test('a dotted doesntHave() means no first-level related row that has the rest (Laravel)', async () => {
    const names = async (query: Promise<Collection<User>>) => (await query).all().map((user) => user.name).sort()
    expect(await names(User.doesntHave('posts.comments').get())).toEqual(['Abigail'])
    expect(await names(User.whereDoesntHave('posts.comments', (query) => query.where('approved', true)).get())).toEqual(['Abigail'])
    expect(await names(User.where('name', 'Taylor').orDoesntHave('posts.comments').get())).toEqual(['Abigail', 'Taylor'])
    expect(await names(User.doesntHave('posts.comments.author').get())).toEqual(['Abigail'])
    // guard: another operator still applies to the last relation
    expect(await names(User.has('posts.comments', '<', 2).get())).toEqual(['Taylor'])
  })
})
