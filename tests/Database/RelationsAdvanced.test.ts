import { Collection } from '@orieljs/collections'
import { ClassRegistry } from '@orieljs/contracts'
import { LogicError, Model, Pivot, Relation, type EloquentCollection } from '@orieljs/database'
import { afterAll, beforeAll, beforeEach, expect, expectTypeOf, test } from 'vitest'
import { describeEachDriver } from './support/drivers'
import { useDatabase, type TestDatabase } from './support/models'

class Country extends Model {
  declare id: number
  protected override table = 'adv_countries'
  protected override fillable = ['name']
  posts() {
    return this.hasManyThrough(Post, User)
  }
}

class User extends Model {
  declare id: number
  declare name: string
  protected override table = 'adv_users'
  protected override fillable = ['name', 'country_id']
  protected override softDeletes = true
  posts() {
    return this.hasMany(Post)
  }
  image() {
    return this.morphOne(Image, 'imageable')
  }
}

class Post extends Model {
  declare id: number
  declare title: string
  protected override table = 'adv_posts'
  protected override fillable = ['title', 'user_id']
  tags() {
    return this.belongsToMany(Tag, 'adv_post_tag').withPivot('note').withTimestamps()
  }
  defaultTags() {
    return this.belongsToMany(Tag)
  }
  comments() {
    return this.morphMany(Comment, 'commentable')
  }
}

class Tag extends Model {
  declare id: number
  declare name: string
  protected override table = 'adv_tags'
  protected override fillable = ['name']
  posts() {
    return this.belongsToMany(Post, 'adv_post_tag')
  }
}

class Video extends Model {
  declare id: number
  protected override table = 'adv_videos'
  protected override fillable = ['title']
  comments() {
    return this.morphMany(Comment, 'commentable')
  }
}

class Comment extends Model {
  declare id: number
  declare body: string
  declare commentable_type: string
  declare commentable_id: number
  protected override table = 'adv_comments'
  protected override fillable = ['body']
  commentable() {
    return this.morphTo('commentable')
  }
}

/** Comments that always load what they belong to. */
class EagerComment extends Comment {
  protected override with = ['commentable']
}

class Image extends Model {
  declare url: string
  protected override table = 'adv_images'
  protected override fillable = ['url']
}

describeEachDriver('advanced relations', (driver, config) => {
  let t: TestDatabase
  const tables = ['adv_post_tag', 'adv_comments', 'adv_images', 'adv_tags', 'adv_posts', 'adv_videos', 'adv_users', 'adv_countries']

  beforeAll(async () => {
    t = useDatabase(driver, config())
    Relation.morphMap({ video: Video })
    for (const table of tables) await t.schema.dropIfExists(table)
    await t.schema.create('adv_countries', (table) => {
      table.id()
      table.string('name')
      table.timestamps()
    })
    await t.schema.create('adv_users', (table) => {
      table.id()
      table.unsignedBigInteger('country_id').nullable()
      table.string('name')
      table.timestamps()
      table.softDeletes()
    })
    await t.schema.create('adv_posts', (table) => {
      table.id()
      table.unsignedBigInteger('user_id').nullable()
      table.string('title')
      table.timestamps()
    })
    await t.schema.create('adv_videos', (table) => {
      table.id()
      table.string('title')
      table.timestamps()
    })
    await t.schema.create('adv_tags', (table) => {
      table.id()
      table.string('name')
      table.timestamps()
    })
    await t.schema.create('adv_post_tag', (table) => {
      table.unsignedBigInteger('post_id')
      table.unsignedBigInteger('tag_id')
      table.string('note').nullable()
      table.timestamps()
      table.primary(['post_id', 'tag_id'])
    })
    await t.schema.create('adv_comments', (table) => {
      table.id()
      table.morphs('commentable')
      table.string('body')
      table.timestamps()
    })
    await t.schema.create('adv_images', (table) => {
      table.id()
      table.morphs('imageable')
      table.string('url')
      table.timestamps()
    })
  })
  afterAll(async () => {
    for (const table of tables) await t.schema.dropIfExists(table)
    Relation.morphMap({}, false)
    await t.close()
  })

  let php: Tag
  let js: Tag
  let sql: Tag
  let post: Post
  let other: Post

  beforeEach(async () => {
    for (const table of tables) await t.db.table(table).truncate()
    ;[php, js, sql] = [await Tag.create({ name: 'php' }), await Tag.create({ name: 'js' }), await Tag.create({ name: 'sql' })]
    post = await Post.create({ title: 'Hello' })
    other = await Post.create({ title: 'Other' })
    t.queries()
  })

  const names = (tags: Collection<Tag>) => tags.all().map((tag) => tag.name).sort()

  test('belongsToMany: attach, detach, pivot data and the default pivot table name', async () => {
    expect(post.defaultTags().getTable()).toBe('post_tag')
    await post.tags().attach(php, { note: 'first' })
    await post.tags().attach([js.id, sql.id])
    expect(names(await post.tags().get())).toEqual(['js', 'php', 'sql'])
    const first = (await post.tags().where('name', 'php').first())!
    expect(first.pivot).toBeInstanceOf(Pivot)
    expect(first.pivot!.getAttribute('note')).toBe('first')
    expect(first.pivot!.getAttribute('created_at')).toBeInstanceOf(Date)
    expect(first.toArray()).toMatchObject({ name: 'php', pivot: { post_id: post.id, tag_id: php.id, note: 'first' } })
    expect(await post.tags().detach(sql)).toBe(1)
    expect(await post.tags().count()).toBe(2)
    expect(await post.tags().detach()).toBe(2)
    expect(await post.tags().count()).toBe(0)
  })

  test('refresh() on a model loaded through a belongsToMany keeps its pivot and reloads its relations', async () => {
    await post.tags().attach(php, { note: 'first' })
    const tag = (await post.tags().first())!
    await tag.load('posts')
    await php.update({ name: 'PHP' })
    await other.tags().attach(php)
    await expect(tag.refresh()).resolves.toBe(tag)
    expect(tag.name).toBe('PHP')
    expect(tag.pivot).toBeInstanceOf(Pivot)
    expect(tag.pivot!.getAttribute('note')).toBe('first')
    expect(tag.getRelation('posts').count()).toBe(2)
  })

  test('belongsToMany: sync, syncWithoutDetaching, toggle, updateExistingPivot and create', async () => {
    await post.tags().attach([php.id, js.id])
    expect(await post.tags().sync({ [js.id]: { note: 'kept' }, [sql.id]: {} })).toEqual({ attached: [sql.id], detached: [php.id], updated: [js.id] })
    expect(names(await post.tags().get())).toEqual(['js', 'sql'])
    expect((await post.tags().wherePivot('note', 'kept').first())?.name).toBe('js')
    expect((await post.tags().syncWithoutDetaching([php.id])).attached).toEqual([php.id])
    expect(await post.tags().toggle([php.id, js.id])).toEqual({ attached: [], detached: [php.id, js.id] })
    await post.tags().updateExistingPivot(sql.id, { note: 'updated' })
    expect((await post.tags().first())?.pivot?.getAttribute('note')).toBe('updated')
    const created = await post.tags().create({ name: 'new' }, { note: 'made' })
    expect((await post.tags().whereKey(created.id).first())?.pivot?.getAttribute('note')).toBe('made')
  })

  test('belongsToMany: eager loading, counts and existence', async () => {
    await post.tags().attach([php.id, js.id])
    await other.tags().attach([js.id])
    t.queries()
    const posts = await Post.with('tags').orderBy('id').get()
    expect(t.queries()).toHaveLength(2)
    expect(posts.all().map((p) => names(p.getRelation('tags')))).toEqual([['js', 'php'], ['js']])
    expectTypeOf(posts.first()!.getRelation('tags')).toEqualTypeOf<EloquentCollection<Tag>>()
    expect((await Post.withCount('tags').orderBy('id').get()).all().map((p) => p.getAttribute('tags_count'))).toEqual([2, 1])
    expect((await Post.whereHas('tags', (q) => q.where('name', 'php')).get()).all().map((p) => p.title)).toEqual(['Hello'])
    expect((await Tag.doesntHave('posts').get()).all().map((tag) => tag.name)).toEqual(['sql'])
    const tags = await Tag.with('posts').orderBy('id').get()
    expect(tags.all().map((tag) => tag.getRelation('posts').count())).toEqual([1, 2, 0])
  })

  test('limit in an eager-load constraint limits each parent', async () => {
    for (const parent of [post, other]) {
      for (const body of ['first', 'second']) await parent.comments().create({ body: `${parent.title} ${body}` })
    }
    const bodies = (posts: Collection<Post>) => posts.all().map((p) => (p.getRelation('comments') as Collection<Comment>).all().map((c) => c.body))
    const latest = await Post.with({ comments: (q) => q.latest('id').limit(1) }).orderBy('id').get()
    expect(bodies(latest)).toEqual([['Hello second'], ['Other second']])
    expect(Object.keys((latest.first()!.getRelation('comments') as Collection<Comment>).first()!.getAttributes())).not.toContain('oriel_row')
    const skipped = await Post.with({ comments: (q) => q.latest('id').offset(1).limit(1) }).orderBy('id').get()
    expect(bodies(skipped)).toEqual([['Hello first'], ['Other first']])
  })

  test('limit in an eager-load constraint limits each parent of a belongsToMany', async () => {
    await post.tags().attach([php.id, js.id])
    await other.tags().attach([js.id, sql.id])
    const posts = await Post.with({ tags: (q) => q.orderBy('adv_tags.name').limit(1) }).orderBy('id').get()
    expect(posts.all().map((p) => names(p.getRelation('tags')))).toEqual([['js'], ['js']])
    expect(posts.all().map((p) => p.getRelation('tags').first()!.pivot!.getAttribute('post_id'))).toEqual([post.id, other.id])
  })

  test('limit in an eager-load constraint limits each parent of a hasManyThrough', async () => {
    const france = await Country.create({ name: 'France' })
    const spain = await Country.create({ name: 'Spain' })
    const marie = await User.create({ name: 'Marie', country_id: france.id })
    const pierre = await User.create({ name: 'Pierre', country_id: france.id })
    const ana = await User.create({ name: 'Ana', country_id: spain.id })
    await marie.posts().create({ title: 'Bonjour' })
    await pierre.posts().create({ title: 'Salut' })
    await ana.posts().create({ title: 'Hola' })
    await ana.posts().create({ title: 'Buenas' })
    const titles = (countries: Collection<Country>) => countries.all().map((c) => (c.getRelation('posts') as Collection<Post>).all().map((p) => p.title))
    const latest = await Country.with({ posts: (query) => query.latest('adv_posts.id').limit(1) }).orderBy('id').get()
    expect(titles(latest)).toEqual([['Salut'], ['Buenas']])
    const skipped = await Country.with({ posts: (query) => query.latest('adv_posts.id').offset(1).limit(1) }).orderBy('id').get()
    expect(titles(skipped)).toEqual([['Bonjour'], ['Hola']])
    for (const country of latest.all()) {
      for (const post of (country.getRelation('posts') as Collection<Post>).all()) {
        expect(Object.keys(post.getAttributes())).not.toContain('oriel_row')
        expect(Object.keys(post.getAttributes())).not.toContain('laravel_through_key')
      }
    }
  })

  test('hasManyThrough: query, eager load, counts; trashed intermediate rows are skipped', async () => {
    const france = await Country.create({ name: 'France' })
    const spain = await Country.create({ name: 'Spain' })
    const marie = await User.create({ name: 'Marie', country_id: france.id })
    const pierre = await User.create({ name: 'Pierre', country_id: france.id })
    await marie.posts().create({ title: 'Bonjour' })
    await pierre.posts().create({ title: 'Salut' })
    expect((await france.posts().orderBy('adv_posts.id').get()).all().map((p) => p.title)).toEqual(['Bonjour', 'Salut'])
    t.queries()
    const countries = await Country.with('posts').orderBy('id').get()
    expect(t.queries()).toHaveLength(2)
    expect(countries.all().map((c) => c.getRelation('posts').count())).toEqual([2, 0])
    expect(countries.first()!.getRelation('posts').first()!.toArray()).not.toHaveProperty('laravel_through_key')
    await pierre.delete()
    expect((await france.posts().get()).all().map((p) => p.title)).toEqual(['Bonjour'])
    expect((await Country.withCount('posts').orderBy('id').get()).all().map((c) => c.getAttribute('posts_count'))).toEqual([1, 0])
    expect((await Country.has('posts').get()).all().map((c) => c.id)).toEqual([france.id])
    expect(spain.exists).toBe(true)
  })

  test('morphMany and morphOne store the type and id; morph map aliases are used', async () => {
    const video = await Video.create({ title: 'Clip' })
    const comment = await post.comments().create({ body: 'On a post' })
    await video.comments().create({ body: 'On a video' })
    expect([comment.commentable_type, comment.commentable_id]).toEqual(['Post', post.id])
    expect((await video.comments().first())?.commentable_type).toBe('video')
    expect((await post.comments().get()).all().map((c) => c.body)).toEqual(['On a post'])

    const posts = await Post.with('comments').withCount('comments').orderBy('id').get()
    expect(posts.all().map((p) => [p.getRelation('comments').count(), p.getAttribute('comments_count')])).toEqual([[1, 1], [0, 0]])
    expect((await Video.has('comments').get()).count()).toBe(1)

    const user = await User.create({ name: 'Img' })
    await user.image().create({ url: 'a.png' })
    expect((await user.image().getResults())?.url).toBe('a.png')
    expect((await User.with('image').whereKey(user.id).firstOrFail()).getRelation('image')?.url).toBe('a.png')
  })

  test('morphTo resolves each type, eager loads one query per type, and associates', async () => {
    const video = await Video.create({ title: 'Clip' })
    await post.comments().create({ body: 'p' })
    await video.comments().create({ body: 'v' })
    const onPost = (await Comment.where('body', 'p').first())!
    expect(await onPost.commentable().getResults()).toBeInstanceOf(Post)
    t.queries()
    const comments = await Comment.with('commentable').orderBy('id').get()
    expect(t.queries()).toHaveLength(3)
    expect(comments.all().map((c) => c.getRelation('commentable')?.constructor.name)).toEqual(['Post', 'Video'])

    const loose = Comment.make({ body: 'loose' })
    loose.commentable().associate(video)
    expect([loose.commentable_type, loose.commentable_id]).toEqual(['video', video.id])
    expect(await Comment.make({ body: 'none' }).commentable().getResults()).toBeNull()
    expect(() => Comment.has('commentable')).toThrow(LogicError)
  })

  test("a child's default with() reaching a morphTo loads each parent without the child's own defaults", async () => {
    const video = await Video.create({ title: 'Clip' })
    await post.comments().create({ body: 'p' })
    await video.comments().create({ body: 'v' })
    const comments = await EagerComment.orderBy('id').get()
    expect(comments.all().map((c) => c.getRelation('commentable')?.constructor.name)).toEqual(['Post', 'Video'])
    expect((await EagerComment.orderBy('id').firstOrFail()).getRelation('commentable')?.getKey()).toBe(post.id)
  })

  test('morphTo eager loading matches rows stored under the class name of a mapped model', async () => {
    const video = await Video.create({ title: 'Clip' })
    const stored = Comment.make({ body: 'legacy' }).forceFill({ commentable_type: 'Video', commentable_id: video.id })
    await stored.save()
    await video.comments().create({ body: 'aliased' })
    const comments = await Comment.with('commentable').orderBy('id').get()
    expect(comments.all().map((c) => [c.commentable_type, c.getRelation('commentable')?.getKey()])).toEqual([
      ['Video', video.id],
      ['video', video.id],
    ])
  })

  test('a morph type naming a class that is not a model is refused', async () => {
    class SendWelcomeEmail {}
    const classes = new Map<string, unknown>([['SendWelcomeEmail', SendWelcomeEmail], ['Tag', Tag]])
    t.app.instance(ClassRegistry, {
      register: () => '',
      nameOf: () => undefined,
      has: (name: string) => classes.has(name),
      resolve: (name: string) => classes.get(name),
    } as unknown as ClassRegistry)
    const comment = await Comment.make({ body: 'bad' }).forceFill({ commentable_type: 'SendWelcomeEmail', commentable_id: 1 })
    await comment.save()
    await expect(Comment.with('commentable').get()).rejects.toThrow(LogicError)
    await expect(Comment.with('commentable').get()).rejects.toThrow('Class [SendWelcomeEmail] is not a model')
    comment.forceFill({ commentable_type: 'Tag', commentable_id: php.id })
    expect(await comment.commentable().getResults()).toBeInstanceOf(Tag)
  })
})
