import { Collection } from '@orieljs/collections'
import {
  DatabaseNotification, DatabaseNotificationCollection, EloquentCollection, LogicError, Model, ModelNotFoundError,
} from '@orieljs/database'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { describeEachDriver } from './support/drivers'
import { useDatabase, type TestDatabase } from './support/models'

class EcollUser extends Model {
  declare id: number
  declare name: string
  protected override table = 'ecoll_users'
  protected override fillable = ['name']
  protected override hidden = ['secret']
  override timestamps = false

  posts() {
    return this.hasMany(EcollPost, 'user_id')
  }

  tags() {
    return this.belongsToMany(EcollTag, 'ecoll_tag_user', 'user_id', 'tag_id')
  }

  getShoutAttribute(): string {
    return this.name.toUpperCase()
  }
}

class EcollPost extends Model {
  declare id: number
  declare title: string
  protected override table = 'ecoll_posts'
  protected override fillable = ['user_id', 'title']
  override timestamps = false

  author() {
    return this.belongsTo(EcollUser, 'user_id')
  }
}

class EcollTag extends Model {
  protected override table = 'ecoll_tags'
  protected override fillable = ['name']
  override timestamps = false
}

test('a database notification collection is what DatabaseNotification queries make (the newCollection() hook)', () => {
  const collection = new DatabaseNotification().newCollection([])
  expect(collection).toBeInstanceOf(DatabaseNotificationCollection)
  expect(collection).toBeInstanceOf(EloquentCollection)
  expect(new EcollUser().newCollection([])).toBeInstanceOf(EloquentCollection)
})

describe('the Eloquent collection without a database', () => {
  const user = (id: number, name: string) => new EcollUser().forceFill({ id, name })

  test('unique(), only() and except() keep the order of a collection that is not in key order', () => {
    const [ann, bob, cat] = [user(1, 'Ann'), user(2, 'Bob'), user(3, 'Cat')]
    const sorted = new EloquentCollection([cat, ann, bob])
    const names = (models: EloquentCollection<EcollUser>) => models.map((model) => model.name).all()
    expect(names(sorted.unique())).toEqual(['Cat', 'Ann', 'Bob'])
    expect(names(sorted.only(2, 3))).toEqual(['Cat', 'Bob'])
    expect(names(sorted.except(1))).toEqual(['Cat', 'Bob'])
    const ann2 = user(1, 'Ann again')
    const withDuplicate = new EloquentCollection([cat, ann, bob, ann2])
    expect(names(withDuplicate.unique())).toEqual(['Cat', 'Ann again', 'Bob'])
  })

  test('containsStrict() and doesntContainStrict() compare instances, not keys', () => {
    const ann = user(1, 'Ann')
    const all = new EloquentCollection([ann, user(2, 'Bob')])
    expect(all.containsStrict(ann)).toBe(true)
    expect(all.containsStrict(user(1, 'Ann'))).toBe(false)
    expect(all.containsStrict(1)).toBe(false)
    expect(all.containsStrict('1')).toBe(false)
    expect(all.containsStrict((model: EcollUser) => model.name === 'Bob')).toBe(true)
    expect(all.containsStrict('name', 'Bob')).toBe(true)
    expect(all.doesntContainStrict(ann)).toBe(false)
    expect(all.doesntContainStrict(user(1, 'Ann'))).toBe(true)
    expect(all.doesntContainStrict(1)).toBe(true)
    expect(all.doesntContainStrict('1')).toBe(true)
    expect(all.contains(user(1, 'Ann'))).toBe(true)
    expect(all.contains('1')).toBe(true)
  })
})

describeEachDriver('the Eloquent collection', (driver, config) => {
  let t: TestDatabase
  let ann: EcollUser
  let bob: EcollUser
  let cat: EcollUser

  beforeAll(async () => {
    t = useDatabase(driver, config())
    for (const table of ['ecoll_tag_user', 'ecoll_tags', 'ecoll_posts', 'ecoll_users']) await t.schema.dropIfExists(table)
    await t.schema.create('ecoll_users', (table) => {
      table.id()
      table.string('name')
      table.string('secret').nullable()
    })
    await t.schema.create('ecoll_posts', (table) => {
      table.id()
      table.unsignedBigInteger('user_id')
      table.string('title')
    })
    await t.schema.create('ecoll_tags', (table) => {
      table.id()
      table.string('name')
    })
    await t.schema.create('ecoll_tag_user', (table) => {
      table.unsignedBigInteger('user_id')
      table.unsignedBigInteger('tag_id')
    })
  })
  afterAll(async () => {
    for (const table of ['ecoll_tag_user', 'ecoll_tags', 'ecoll_posts', 'ecoll_users']) await t.schema.dropIfExists(table)
    await t.close()
  })
  beforeEach(async () => {
    for (const table of ['ecoll_tag_user', 'ecoll_tags', 'ecoll_posts', 'ecoll_users']) await t.db.table(table).truncate()
    ann = await EcollUser.create({ name: 'Ann' })
    bob = await EcollUser.create({ name: 'Bob' })
    cat = await EcollUser.create({ name: 'Cat' })
    for (const [user, title] of [[ann, 'A1'], [ann, 'A2'], [bob, 'B1']] as const) await EcollPost.create({ user_id: user.id, title })
    const tag = await EcollTag.create({ name: 'red' })
    await ann.tags().attach(tag.getKey())
    t.queries()
  })

  const users = () => EcollUser.query().orderBy('id').get()

  test('queries, relations and eager loads return it; methods keep it, type-changing ones return a plain Collection', async () => {
    expect(await users()).toBeInstanceOf(EloquentCollection)
    expect(await EcollUser.all()).toBeInstanceOf(EloquentCollection)
    expect(await EcollUser.findMany([ann.id, bob.id])).toBeInstanceOf(EloquentCollection)
    expect(await EcollUser.findMany([])).toBeInstanceOf(EloquentCollection)
    expect(await EcollUser.findOrFail([ann.id])).toBeInstanceOf(EloquentCollection)
    expect(await ann.posts().get()).toBeInstanceOf(EloquentCollection)
    expect(await ann.tags().get()).toBeInstanceOf(EloquentCollection)
    const loaded = await EcollUser.query().with('posts', 'tags').orderBy('id').get()
    expect(loaded.first()!.getRelation('posts')).toBeInstanceOf(EloquentCollection)
    expect(loaded.last()!.getRelation('posts')).toBeInstanceOf(EloquentCollection)
    expect(loaded.first()!.getRelation('tags')).toBeInstanceOf(EloquentCollection)
    let chunked: unknown
    await EcollUser.chunk(2, (chunk) => {
      chunked ??= chunk
    })
    expect(chunked).toBeInstanceOf(EloquentCollection)
    const all = await users()
    expect(all.filter((user) => user.name !== 'Bob')).toBeInstanceOf(EloquentCollection)
    expect(all.sortByDesc('name').first()?.name).toBe('Cat')
    const names = all.map((user) => user.name)
    expect(names).toBeInstanceOf(Collection)
    expect(names).not.toBeInstanceOf(EloquentCollection)
    expect(all.toBase()).not.toBeInstanceOf(EloquentCollection)
    expect(all.toBase().all()).toEqual(all.all())
  })

  test('find() by key, by model or by keys; findOrFail()', async () => {
    const all = await users()
    expect(all.find(bob.id)?.name).toBe('Bob')
    expect(all.find(String(bob.id))?.name).toBe('Bob')
    expect(all.find(bob)?.name).toBe('Bob')
    expect(all.find(999)).toBeUndefined()
    expect(all.find(999, 'none')).toBe('none')
    const some = all.find([cat.id, ann.id])
    expect(some).toBeInstanceOf(EloquentCollection)
    expect(some.map((user) => user.name).all()).toEqual(['Ann', 'Cat'])
    expect(all.find(new Collection([bob.id])).count()).toBe(1)
    expect(new EloquentCollection<EcollUser>().find([1]).count()).toBe(0)
    expect(all.findOrFail(ann.id).name).toBe('Ann')
    expect(all.findOrFail([ann.id, bob.id]).count()).toBe(2)
    expect(() => all.findOrFail(999)).toThrow(ModelNotFoundError)
    expect(() => all.findOrFail(999)).toThrow('No query results for model [EcollUser] 999')
    expect(() => all.findOrFail([ann.id, 998, 999])).toThrow('No query results for model [EcollUser] 998, 999')
  })

  test('modelKeys(), getDictionary() and contains() by model or key', async () => {
    const all = await users()
    expect(all.modelKeys()).toEqual([ann.id, bob.id, cat.id])
    expect(Object.keys(all.getDictionary())).toEqual([String(ann.id), String(bob.id), String(cat.id)])
    expect(all.getDictionary()[String(bob.id)]?.name).toBe('Bob')
    const other = (await EcollUser.find(bob.id))!
    expect(all.contains(other)).toBe(true)
    expect(all.contains(bob.id)).toBe(true)
    expect(all.contains(String(cat.id))).toBe(true)
    expect(all.contains(999)).toBe(false)
    expect(all.contains((user: EcollUser) => user.name === 'Cat')).toBe(true)
    expect(all.contains('name', 'Bob')).toBe(true)
    expect(all.doesntContain(999)).toBe(true)
    expect(all.doesntContain(other)).toBe(false)
  })

  test('load() runs one query per relation for every model; loadMissing() skips what is loaded', async () => {
    const all = await users()
    t.queries()
    await all.load('posts', 'tags')
    expect(t.queries()).toHaveLength(2)
    expect(all.map((user) => user.getRelation('posts').count()).all()).toEqual([2, 1, 0])
    await all.load({ posts: (query) => query.where('title', 'A2') })
    expect(all.first()!.getRelation('posts').map((post) => post.title).all()).toEqual(['A2'])
    t.queries()
    await all.loadMissing('posts', 'tags')
    expect(t.queries()).toEqual([])
    await all.loadMissing('posts.author')
    expect(t.queries()).toHaveLength(1)
    expect(all.first()!.getRelation('posts').first()!.getRelation('author')?.name).toBe('Ann')
    expect(await new EloquentCollection<EcollUser>().load('posts')).toBeInstanceOf(EloquentCollection)
  })

  test('loadCount() adds the counts with one query and leaves the models clean', async () => {
    const all = await users()
    t.queries()
    await all.loadCount('posts', { 'posts as a1_count': (query) => query.where('title', 'A1') })
    expect(t.queries()).toHaveLength(1)
    expect(all.map((user) => Number(user.getAttribute('posts_count'))).all()).toEqual([2, 1, 0])
    expect(all.map((user) => Number(user.getAttribute('a1_count'))).all()).toEqual([1, 0, 0])
    expect(all.first()!.isDirty()).toBe(false)
    await ann.loadCount('tags')
    expect(Number(ann.getAttribute('tags_count'))).toBe(1)
  })

  test('fresh() reloads the models from the database, dropping the deleted ones', async () => {
    const all = await users()
    await t.db.table('ecoll_users').where('id', bob.id).update({ name: 'Robert' })
    await t.db.table('ecoll_users').where('id', cat.id).delete()
    const fresh = await all.fresh('posts')
    expect(fresh).toBeInstanceOf(EloquentCollection)
    expect(fresh.map((user) => user.name).all()).toEqual(['Ann', 'Robert'])
    expect(fresh.first()!.relationLoaded('posts')).toBe(true)
    expect(all.find(bob.id)?.name).toBe('Bob')
    expect((await new EloquentCollection<EcollUser>().fresh()).count()).toBe(0)
  })

  test('diff(), intersect(), unique(), only(), except() and merge() compare models by key', async () => {
    const all = await users()
    const again = await users()
    const someOfThem = (await EcollUser.findMany([bob.id])).concat([(await EcollUser.find(cat.id))!])
    expect(all.diff(someOfThem).modelKeys()).toEqual([ann.id])
    expect(all.intersect(someOfThem).modelKeys()).toEqual([bob.id, cat.id])
    expect(all.concat(again).unique().modelKeys()).toEqual([ann.id, bob.id, cat.id])
    expect(all.concat(again).unique('name').count()).toBe(3)
    expect(all.only(cat.id, ann.id).modelKeys()).toEqual([ann.id, cat.id])
    expect(all.only([bob.id]).modelKeys()).toEqual([bob.id])
    expect(all.except(bob.id).modelKeys()).toEqual([ann.id, cat.id])
    const renamed = (await EcollUser.find(bob.id))!
    renamed.name = 'Robert'
    const merged = all.merge([renamed, EcollUser.make({ name: 'Unsaved' })])
    expect(merged.map((user) => user.name).all()).toEqual(['Ann', 'Robert', 'Cat', 'Unsaved'])
    for (const result of [all.diff(again), all.intersect(again), all.unique(), all.only(ann.id), all.except(ann.id), merged]) {
      expect(result).toBeInstanceOf(EloquentCollection)
    }
  })

  test('makeHidden(), makeVisible(), setVisible(), setHidden() and append() apply to every model', async () => {
    const all = await users()
    expect(all.makeVisible('secret').first()!.toArray()).toHaveProperty('secret')
    expect(all.makeHidden('name').first()!.toArray()).not.toHaveProperty('name')
    expect(all.setVisible(['id']).toArray()).toEqual([{ id: ann.id }, { id: bob.id }, { id: cat.id }])
    all.setVisible([]).setHidden(['secret', 'name']).append('shout')
    expect(all.first()!.toArray()).toEqual({ id: ann.id, shout: 'ANN' })
  })

  test('toQuery() is a query of exactly these models', async () => {
    const some = (await users()).filter((user) => user.name !== 'Ann')
    expect(await some.toQuery().update({ name: 'Renamed' })).toBe(2)
    expect((await users()).map((user) => user.name).all()).toEqual(['Ann', 'Renamed', 'Renamed'])
    expect(() => new EloquentCollection<EcollUser>().toQuery()).toThrow(LogicError)
    expect(() => new EloquentCollection<EcollUser>().toQuery()).toThrow('Unable to create query for empty collection.')
    const mixed = new EloquentCollection<Model>([ann, (await EcollPost.first())!])
    expect(() => mixed.toQuery()).toThrow('Unable to create query for collection with mixed types.')
  })
})

describe('the model methods go through the collection', () => {
  test('load(), loadMissing() and loadCount() on one model', async () => {
    const t = useDatabase('sqlite', { driver: 'sqlite', database: ':memory:' })
    try {
      await t.schema.create('ecoll_users', (table) => {
        table.id()
        table.string('name')
        table.string('secret').nullable()
      })
      await t.schema.create('ecoll_posts', (table) => {
        table.id()
        table.unsignedBigInteger('user_id')
        table.string('title')
      })
      const user = await EcollUser.create({ name: 'Ann' })
      await EcollPost.create({ user_id: user.id, title: 'A1' })
      await user.loadCount('posts')
      expect(Number(user.getAttribute('posts_count'))).toBe(1)
      expect(await user.loadMissing('posts')).toBe(user)
      expect(user.getRelation('posts')).toBeInstanceOf(EloquentCollection)
    } finally {
      await t.close()
    }
  })

  test('loadCount() on a collection holding a soft-deleted model loads its counts too, in one query', async () => {
    class EcollTrashableUser extends EcollUser {
      protected override softDeletes = true
    }
    const t = useDatabase('sqlite', { driver: 'sqlite', database: ':memory:' })
    try {
      await t.schema.create('ecoll_users', (table) => {
        table.id()
        table.string('name')
        table.string('secret').nullable()
        table.softDeletes()
      })
      await t.schema.create('ecoll_posts', (table) => {
        table.id()
        table.unsignedBigInteger('user_id')
        table.string('title')
      })
      const ann = await EcollTrashableUser.create({ name: 'Ann' })
      const bob = await EcollTrashableUser.create({ name: 'Bob' })
      for (const [user, title] of [[ann, 'A1'], [bob, 'B1'], [bob, 'B2']] as const) await EcollPost.create({ user_id: user.id, title })
      await bob.delete()
      const all = await EcollTrashableUser.withTrashed().orderBy('id').get()
      expect(all.last()!.trashed()).toBe(true)
      t.queries()
      await all.loadCount('posts')
      expect(t.queries()).toHaveLength(1)
      expect(all.map((user) => Number(user.getAttribute('posts_count'))).all()).toEqual([1, 2])
    } finally {
      await t.close()
    }
  })
})
