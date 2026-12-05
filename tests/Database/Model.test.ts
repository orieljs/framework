import { Collection } from '@orieljs/collections'
import { Builder, EloquentCollection, LengthAwarePaginator, Model, ModelNotFoundError, raw, type Scope } from '@orieljs/database'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { describeEachDriver } from './support/drivers'
import { normalizeSql, useDatabase, type TestDatabase } from './support/models'

class User extends Model {
  declare id: number
  declare name: string
  declare email: string
  declare is_admin: boolean
  declare votes: number
  declare settings: { theme: string } | null
  declare created_at: Date
  declare updated_at: Date

  protected override table = 'm_users'
  protected override fillable = ['name', 'email', 'votes', 'settings']
  protected override casts = { is_admin: 'boolean', settings: 'json' } as const
}

class GuardedUser extends User {
  protected override fillable: string[] = []
  protected override guarded = ['is_admin']
}

class Post extends Model {
  declare id: number
  declare user_id: number
  declare title: string
  declare votes: number
  declare featured: boolean
  declare published_at: Date | null

  protected override table = 'm_posts'
  protected override fillable = ['user_id', 'title', 'votes', 'featured', 'published_at']
  protected override casts = { published_at: 'datetime', featured: 'boolean' } as const

  static scopePublished(query: Builder<Post>) {
    return query.whereNotNull('published_at')
  }

  static scopeOfTitle(query: Builder<Post>, title: string) {
    return query.where('title', title)
  }

  static scopePopular(query: Builder<Post>) {
    query.where('votes', '>', 100).orWhere('featured', true)
  }
}

class VisibleScope implements Scope {
  apply(builder: Builder<Post>) {
    builder.where('votes', '>=', 0)
  }
}

class ScopedPost extends Post {
  static override booted() {
    this.addGlobalScope('published', (query) => query.whereNotNull('published_at'))
    this.addGlobalScope(new VisibleScope())
  }
}

/** A global scope that orders: the cursor still pages on the query's own orders, as in Laravel. */
class OrderedPost extends Post {
  static override booted() {
    this.addGlobalScope('by votes', (query) => query.orderBy('votes'))
  }
}

describeEachDriver('models', (driver, config) => {
  let t: TestDatabase

  beforeAll(async () => {
    t = useDatabase(driver, config())
    await t.schema.dropIfExists('m_posts')
    await t.schema.dropIfExists('m_users')
    await t.schema.create('m_users', (table) => {
      table.id()
      table.string('name')
      table.string('email').unique()
      table.boolean('is_admin').default(false)
      table.integer('votes').default(0)
      table.json('settings').nullable()
      table.timestamps()
    })
    await t.schema.create('m_posts', (table) => {
      table.id()
      table.unsignedBigInteger('user_id').default(0)
      table.string('title')
      table.integer('votes').default(0)
      table.boolean('featured').default(false)
      table.timestamp('published_at').nullable()
      table.timestamps()
    })
  })
  afterAll(async () => {
    await t.schema.dropIfExists('m_posts')
    await t.schema.dropIfExists('m_users')
    await t.close()
  })
  beforeEach(async () => {
    await t.db.table('m_posts').truncate()
    await t.db.table('m_users').truncate()
    t.queries()
  })

  test('a number written to a datetime attribute, or by a query update(), is stored as Unix seconds', async () => {
    const post = await Post.create({ title: 'Dated', published_at: 1_767_225_600 })
    const read = async () => (await Post.findOrFail(post.id)).published_at?.toISOString()
    expect(await read()).toBe('2026-01-01T00:00:00.000Z')
    await Post.query().whereKey(post.id).update({ published_at: 1_767_312_000 })
    expect(await read()).toBe('2026-01-02T00:00:00.000Z')
    await Post.query().whereKey(post.id).update({ published_at: new Date(Date.UTC(2026, 0, 3)) })
    expect(await read()).toBe('2026-01-03T00:00:00.000Z')
    await Post.query().whereKey(post.id).update({ published_at: raw("'2026-01-04 00:00:00'") })
    expect(await read()).toBe('2026-01-04T00:00:00.000Z')
    await Post.query().whereKey(post.id).update({ published_at: null })
    expect(await read()).toBeUndefined()
  })

  test('a query update() passes a string written to a date column as given, for the database to read', async () => {
    const post = await Post.create({ title: 'Dated' })
    await Post.query().whereKey(post.id).update({ published_at: '2026-01-05 00:00:00' })
    expect((await Post.findOrFail(post.id)).published_at?.toISOString()).toBe('2026-01-05T00:00:00.000Z')
    // A value only the database knows (PostgreSQL's 'infinity'; SQLite keeps any text) reaches it unparsed.
    if (driver !== 'mysql') await expect(Post.query().whereKey(post.id).update({ published_at: 'infinity' })).resolves.toBe(1)
  })

  test('a save writes its dates as before (guard)', async () => {
    const post = await Post.create({ title: 'Kept', published_at: new Date(Date.UTC(2026, 0, 2, 3, 4, 5)) })
    post.title = 'Changed'
    await post.save()
    const row = await t.db.table('m_posts').where('id', post.id).first()
    expect(String(row!.published_at)).toBe('2026-01-02 03:04:05')
  })

  const taylor = () => User.create({ name: 'Taylor', email: 'taylor@example.com', votes: 10 })

  test('create() inserts, sets the key and timestamps, and marks the model as existing', async () => {
    const user = await taylor()
    expect(user).toBeInstanceOf(User)
    expect(user.exists).toBe(true)
    expect(user.wasRecentlyCreated).toBe(true)
    expect(typeof user.id).toBe('number')
    expect(user.created_at).toBeInstanceOf(Date)
    expect(user.created_at.getTime()).toBe(user.updated_at.getTime())
    expect(user.isDirty()).toBe(false)
    const found = await User.find(user.id)
    expect(found?.name).toBe('Taylor')
    expect(found?.is_admin).toBe(false)
    expect(found?.created_at.getTime()).toBe(user.created_at.getTime())
  })

  test('mass assignment: an injected is_admin never reaches the database (Review Focus #3)', async () => {
    const user = await User.create({ name: 'Mallory', email: 'mallory@example.com', is_admin: true, id: 999 })
    expect(user.id).not.toBe(999)
    expect((await user.fresh())?.is_admin).toBe(false)
  })

  test('mass assignment: padded or re-cased guarded keys never reach the database', async () => {
    const keys = [' is_admin', 'is_admin ', 'IS_ADMIN', 'Is_Admin']
    for (const [i, key] of keys.entries()) {
      const user = await GuardedUser.create({ name: 'Mallory', email: `mallory${i}@example.com`, [key]: true })
      expect((await User.find(user.id))?.is_admin).toBe(false)
      await user.update({ name: 'Mallory 2', [key]: true })
      const fresh = await User.find(user.id)
      expect(fresh?.name).toBe('Mallory 2')
      expect(fresh?.is_admin).toBe(false)
    }
  })

  test('save() writes only dirty columns, and nothing at all for a clean model (Review Focus #5)', async () => {
    const user = await taylor()
    t.queries()
    expect(await user.save()).toBe(true)
    expect(t.queries()).toEqual([])

    user.name = 'Otwell'
    await user.save()
    expect(t.queries()).toEqual(['update m_users set name = ?, updated_at = ? where id = ?'])
    expect(user.wasChanged('name')).toBe(true)

    await user.update({ settings: { theme: 'dark' } })
    user.settings!.theme = 'light'
    await user.save()
    expect((await User.find(user.id))?.settings).toEqual({ theme: 'light' })
  })

  test('find, findOrFail, findMany, first, firstWhere, all, count, pluck and value', async () => {
    const one = await taylor()
    const two = await User.create({ name: 'Abigail', email: 'abigail@example.com', votes: 5 })
    expect((await User.findMany([one.id, two.id])).count()).toBe(2)
    expect(await User.find(12345)).toBeUndefined()
    const several = await User.find([one.id, two.id, 12345])
    expect(several).toBeInstanceOf(EloquentCollection)
    expect((several as EloquentCollection<User>).all().map((user) => user.name).sort()).toEqual(['Abigail', 'Taylor'])
    t.queries()
    expect((await User.find([])).count()).toBe(0)
    expect(t.queries()).toEqual([])
    const error = await User.findOrFail(12345).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ModelNotFoundError)
    expect(error).toMatchObject({ kind: 'ModelNotFound', status: 404, model: 'User', ids: [12345] })
    await expect(User.findOrFail([one.id, 12345])).rejects.toThrow(ModelNotFoundError)
    expect((await User.where('votes', '>', 7).first())?.name).toBe('Taylor')
    expect((await User.firstWhere('name', 'Abigail'))?.id).toBe(two.id)
    await expect(User.where('name', 'Nobody').firstOrFail()).rejects.toThrow('No query results for model [User].')
    const all = await User.all()
    expect(all).toBeInstanceOf(Collection)
    expect(all.count()).toBe(2)
    expect(await User.count()).toBe(2)
    expect((await User.orderBy('id').pluck('is_admin')).all()).toEqual([false, false])
    expect(await User.where('name', 'Taylor').value('votes')).toBe(10)
  })

  test('firstOrNew, firstOrCreate, updateOrCreate and createOrFirst', async () => {
    const existing = await taylor()
    expect((await User.firstOrNew({ email: 'taylor@example.com' })).id).toBe(existing.id)
    const fresh = await User.firstOrNew({ email: 'new@example.com' }, { name: 'New' })
    expect(fresh.exists).toBe(false)
    expect(fresh.name).toBe('New')

    expect((await User.firstOrCreate({ email: 'taylor@example.com' }, { name: 'Ignored' })).name).toBe('Taylor')
    const created = await User.firstOrCreate({ email: 'jess@example.com' }, { name: 'Jess' })
    expect(created.wasRecentlyCreated).toBe(true)

    const updated = await User.updateOrCreate({ email: 'taylor@example.com' }, { votes: 50 })
    expect(updated.id).toBe(existing.id)
    expect((await existing.refresh()).votes).toBe(50)
    expect((await User.updateOrCreate({ email: 'mo@example.com' }, { name: 'Mo' })).wasRecentlyCreated).toBe(true)

    // A concurrent insert of the same unique email: createOrFirst returns that row instead of failing.
    const raced = await User.query().createOrFirst({ email: 'taylor@example.com' }, { name: 'Racer' })
    expect(raced.id).toBe(existing.id)
    expect(await User.count()).toBe(3)
  })

  test('delete, destroy, refresh, fresh, increment and is()', async () => {
    const user = await taylor()
    const copy = (await User.find(user.id))!
    expect(copy.is(user)).toBe(true)
    await User.where('id', user.id).update({ name: 'Changed' })
    expect((await user.refresh()).name).toBe('Changed')

    await user.increment('votes', 5)
    expect(user.votes).toBe(15)
    expect(user.isDirty()).toBe(false)
    expect((await user.fresh())?.votes).toBe(15)

    expect(await user.delete()).toBe(true)
    expect(user.exists).toBe(false)
    expect(await user.fresh()).toBeUndefined()
    expect(await user.delete()).toBe(false)

    const a = await User.create({ name: 'A', email: 'a@example.com' })
    const b = await User.create({ name: 'B', email: 'b@example.com' })
    expect(await User.destroy(a.id, [b.id, 999])).toBe(2)
    expect(await User.count()).toBe(0)
  })

  test('pagination, chunking and lazy iteration return models', async () => {
    for (const name of ['a', 'b', 'c']) await User.create({ name, email: `${name}@example.com` })
    const page = await User.orderBy('id').paginate(2)
    expect(page).toBeInstanceOf(LengthAwarePaginator)
    expect(page.items()[0]).toBeInstanceOf(User)
    expect(page.toArray()).toMatchObject({ total: 3, data: [{ name: 'a' }, { name: 'b' }] })
    const names: string[] = []
    await User.chunk(2, (users) => void names.push(...users.all().map((u) => u.name)))
    expect(names).toEqual(['a', 'b', 'c'])
    expect((await User.lazy(2).map((u) => u.name).collect()).all()).toEqual(['a', 'b', 'c'])
    expect((await User.query().cursorPaginate(2)).items().map((u) => u.name)).toEqual(['a', 'b'])
  })

  test('local scopes work on the builder and as static proxies; an "or" inside a scope is grouped', async () => {
    await Post.create({ title: 'Draft' })
    await Post.create({ title: 'Live', published_at: new Date() })
    await Post.create({ title: 'Hot', votes: 500, published_at: new Date() })
    expect((await Post.query().published().ofTitle('Live').get()).count()).toBe(1)
    Post.bootIfNotBooted()
    const typed = Post as typeof Post & { published(): ReturnType<typeof Post.query> }
    expect(await typed.published().count()).toBe(2)
    expect(normalizeSql(Post.where('user_id', 1).popular().toSql())).toBe(
      'select * from m_posts where user_id = ? and (votes > ? or featured = ?)',
    )
    expect(await Post.where('title', 'Draft').popular().count()).toBe(0)
  })

  test('global scopes apply to every query and wrap the query\'s own "or" clauses', async () => {
    await Post.create({ title: 'Draft' })
    await Post.create({ title: 'Live', published_at: new Date() })
    expect(await ScopedPost.count()).toBe(1)
    expect((await ScopedPost.all()).all().map((post) => post.title)).toEqual(['Live'])
    expect(normalizeSql(ScopedPost.where('title', 'Draft').orWhere('title', 'Live').toSql())).toBe(
      'select * from m_posts where (title = ? or title = ?) and published_at is not null and votes >= ?',
    )
    expect(await ScopedPost.where('title', 'Draft').orWhere('title', 'Live').count()).toBe(1)
    expect(await ScopedPost.withoutGlobalScope('published').count()).toBe(2)
    expect(await ScopedPost.query().withoutGlobalScope(VisibleScope).withoutGlobalScope('published').count()).toBe(2)
    expect(await ScopedPost.withoutGlobalScopes().count()).toBe(2)
    expect(ScopedPost.hasGlobalScope(VisibleScope)).toBe(true)
    expect(await ScopedPost.query().update({ votes: 7 })).toBe(1)
    expect(await ScopedPost.query().delete()).toBe(1)
    expect(await Post.count()).toBe(1)
  })

  // What the builder and attribute fast paths keep (they pass before and after; the measurements are their red).
  test('find(), first(), get(), value(), pluck() and paginate() leave the builder they are called on as it was', async () => {
    await Post.create({ title: 'One', votes: 5, published_at: new Date() })
    await Post.create({ title: 'Two', votes: 200, published_at: new Date() })
    const query = ScopedPost.query().where('votes', '>', 1).orderBy('id')
    const before = [normalizeSql(query.toSql()), query.getBindings()]
    expect((await query.find(1))?.title).toBe('One')
    expect((await query.first())?.title).toBe('One')
    expect((await query.get()).map((post) => post.title).all()).toEqual(['One', 'Two'])
    expect(await query.value('title')).toBe('One')
    expect((await query.pluck('title')).all()).toEqual(['One', 'Two'])
    expect((await query.paginate(1)).items().map((post) => post.title)).toEqual(['One'])
    expect([normalizeSql(query.toSql()), query.getBindings()]).toEqual(before)
  })

  test("find() runs the model's global scopes on its own copy, never on the builder", async () => {
    const hidden = await Post.create({ title: 'Draft', votes: 5 })
    const query = ScopedPost.query()
    const sql = normalizeSql(query.toSql())
    expect(await query.find(hidden.id)).toBeUndefined()
    expect(await query.withoutGlobalScope('published').find(hidden.id)).toBeDefined()
    expect(normalizeSql(ScopedPost.query().toSql())).toBe(sql)
  })

  test("cursorPaginate()'s cursor names the query's own orders, not a global scope's", async () => {
    for (const [title, votes] of [['a', 3], ['b', 1], ['c', 2]] as const) await Post.create({ title, votes })
    const first = await OrderedPost.query().cursorPaginate(2)
    expect(Object.keys(first.nextCursor()!.toArray()).filter((key) => !key.startsWith('_'))).toEqual(['m_posts.id'])
    const narrow = await OrderedPost.query().cursorPaginate(2, ['id', 'title'])
    expect(narrow.items().map((post) => post.title)).toEqual(['a', 'b'])
    const next = await OrderedPost.query().cursorPaginate(2, ['id', 'title'], 'cursor', narrow.nextCursor())
    expect(next.items().map((post) => post.title)).toEqual(['c'])
  })

  test("a clone's wheres, orders, joins and global scopes are its own", async () => {
    const query = ScopedPost.query().where('votes', '>', 1)
    const before = [normalizeSql(query.toSql()), query.getBindings(), query.removedScopeNames()]
    const copy = query.clone().where('title', 'x').orderBy('id').join('m_users', 'm_users.id', '=', 'm_posts.user_id').withoutGlobalScope('published')
    expect(copy.removedScopeNames()).toEqual(['published'])
    expect([normalizeSql(query.toSql()), query.getBindings(), query.removedScopeNames()]).toEqual(before)
  })

  test('property reads go through accessors and casts, and writes through mutators and casts, as before', async () => {
    class Shouting extends User {
      getNameAttribute(value: unknown) {
        return String(value).toUpperCase()
      }
      setEmailAttribute(value: unknown) {
        this.attributes.email = String(value).toLowerCase()
      }
    }
    const user = await Shouting.create({ name: 'ann', email: 'ANN@EXAMPLE.COM', settings: { theme: 'dark' } })
    const fresh = (await Shouting.find(user.id))!
    expect([fresh.name, fresh.email, fresh.is_admin, fresh.settings, fresh.created_at instanceof Date]).toEqual(['ANN', 'ann@example.com', false, { theme: 'dark' }, true])
    fresh.is_admin = 1 as never
    fresh.settings = { theme: 'light' }
    expect([fresh.is_admin, fresh.settings, fresh.getAttributes().settings]).toEqual([true, { theme: 'light' }, '{"theme":"light"}'])
  })

  test('a model that overrides getAttribute, getCasts or castAttribute sees its override on property reads', async () => {
    class Overriding extends User {
      override getCasts() {
        return { ...super.getCasts(), votes: 'string' as const }
      }
      protected override castAttribute(key: string, value: unknown, useCache = true): unknown {
        return key === 'name' ? `cast:${String(value)}` : super.castAttribute(key, value, useCache)
      }
      override getAttribute<T = unknown>(key: string): T {
        return (key === 'nickname' ? 'from getAttribute' : super.getAttribute(key)) as T
      }
    }
    const user = await Overriding.create({ name: 'ann', email: 'ann@example.com', votes: 5 })
    const fresh = (await Overriding.find(user.id))! as Overriding & { nickname: string }
    expect([fresh.votes, fresh.name, fresh.nickname]).toEqual(['5', 'cast:ann', 'from getAttribute'])
  })

  test('a local scope called on the builder still applies, and an unknown name is undefined', async () => {
    await Post.create({ title: 'One', votes: 5, published_at: new Date() })
    await Post.create({ title: 'Two', votes: 5 })
    const query = Post.query() as Builder<Post> & { published(): Builder<Post>; ofTitle(title: string): Builder<Post> }
    expect((await query.published().get()).map((post) => post.title).all()).toEqual(['One'])
    expect((await (Post.query() as typeof query).ofTitle('Two').get()).map((post) => post.title).all()).toEqual(['Two'])
    expect((Post.query() as unknown as Record<string, unknown>).nothingByThatName).toBeUndefined()
  })
})
