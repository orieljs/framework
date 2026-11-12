import { Collection } from '@orieljs/collections'
import { Builder, EloquentCollection, LengthAwarePaginator, Model, ModelNotFoundError, type Scope } from '@orieljs/database'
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
})
