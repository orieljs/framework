import { EloquentCollection, Model, raw } from '@orieljs/database'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { describeEachDriver } from './support/drivers'
import { useDatabase, type TestDatabase } from './support/models'

class AggUser extends Model {
  declare id: number
  declare name: string
  protected override table = 'agg_users'
  protected override fillable = ['name']
  override timestamps = false

  orders() {
    return this.hasMany(AggOrder, 'user_id')
  }
}

class AggOrder extends Model {
  protected override table = 'agg_orders'
  protected override fillable = ['user_id', 'price', 'qty', 'shipped_at']
  protected override softDeletes = true
  override timestamps = false
}

class AggScopedUser extends AggUser {
  static override booted() {
    this.addGlobalScope('orders_exist', (query) => query.withExists('orders'))
  }
}

class AggEagerUser extends AggUser {
  static override booted() {
    this.addGlobalScope('with_orders', (query) => query.with('orders'))
  }
}

const amount = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value))

describe('the aggregate subqueries (Laravel 12 withAggregate())', () => {
  let t: TestDatabase
  beforeAll(() => {
    t = useDatabase('sqlite', { driver: 'sqlite', database: ':memory:' })
  })
  afterAll(() => t.close())

  test('withSum() selects a correlated sum named <relation>_sum_<column>, inside the related global scopes', () => {
    expect(AggUser.query().withSum('orders', 'price').toSql()).toBe(
      'select "agg_users".*, (select sum("agg_orders"."price") from "agg_orders" where "agg_users"."id" = "agg_orders"."user_id" ' +
        'and "agg_orders"."deleted_at" is null) as "orders_sum_price" from "agg_users"',
    )
  })

  test('withExists() selects exists (…) as <relation>_exists; an expression is aggregated as written', () => {
    expect(AggUser.query().withExists('orders').toSql()).toBe(
      'select "agg_users".*, exists (select * from "agg_orders" where "agg_users"."id" = "agg_orders"."user_id" ' +
        'and "agg_orders"."deleted_at" is null) as "orders_exists" from "agg_users"',
    )
    expect(AggUser.query().select('id').withMax('orders', raw('price * qty')).toSql()).toBe(
      'select "id", (select max(price * qty) from "agg_orders" where "agg_users"."id" = "agg_orders"."user_id" ' +
        'and "agg_orders"."deleted_at" is null) as "orders_max_price_qty" from "agg_users"',
    )
  })
})

describeEachDriver('relation aggregates', (driver, config) => {
  let t: TestDatabase
  let ann: AggUser
  let bob: AggUser
  let cat: AggUser

  beforeAll(async () => {
    t = useDatabase(driver, config())
    await t.schema.dropIfExists('agg_orders')
    await t.schema.dropIfExists('agg_users')
    await t.schema.create('agg_users', (table) => {
      table.id()
      table.string('name')
    })
    await t.schema.create('agg_orders', (table) => {
      table.id()
      table.unsignedBigInteger('user_id')
      table.decimal('price', 8, 2)
      table.integer('qty')
      table.dateTime('shipped_at').nullable()
      table.softDeletes()
    })
  })
  afterAll(async () => {
    await t.schema.dropIfExists('agg_orders')
    await t.schema.dropIfExists('agg_users')
    await t.close()
  })
  beforeEach(async () => {
    await t.db.table('agg_orders').truncate()
    await t.db.table('agg_users').truncate()
    ann = await AggUser.create({ name: 'Ann' })
    bob = await AggUser.create({ name: 'Bob' })
    cat = await AggUser.create({ name: 'Cat' })
    await AggOrder.create({ user_id: ann.id, price: '10.50', qty: 1, shipped_at: new Date(Date.UTC(2026, 0, 2)) })
    await AggOrder.create({ user_id: ann.id, price: '20.00', qty: 2, shipped_at: new Date(Date.UTC(2026, 0, 9)) })
    await (await AggOrder.create({ user_id: ann.id, price: '100.00', qty: 1 })).delete()
    await AggOrder.create({ user_id: bob.id, price: '5.25', qty: 4 })
    t.queries()
  })

  const users = () => AggUser.query().orderBy('id')
  const column = async (query: ReturnType<typeof users>, name: string) => (await query.get()).map((user) => user.getAttribute(name)).all()

  test('withSum(), withAvg(), withMin() and withMax(): one subquery each, soft-deleted rows left out, null without rows', async () => {
    expect((await column(users().withSum('orders', 'price'), 'orders_sum_price')).map(amount)).toEqual([30.5, 5.25, null])
    expect((await column(users().withAvg('orders', 'qty'), 'orders_avg_qty')).map(amount)).toEqual([1.5, 4, null])
    expect((await column(users().withMin('orders', 'price'), 'orders_min_price')).map(amount)).toEqual([10.5, 5.25, null])
    expect((await column(users().withMax('orders', 'price'), 'orders_max_price')).map(amount)).toEqual([20, 5.25, null])
    const latest = await column(users().withMax('orders', 'shipped_at'), 'orders_max_shipped_at')
    expect(String(latest[0])).toContain('2026-01-09')
    expect(latest[2]).toBeNull()
  })

  // Only MySQL allows a HAVING on a selected alias without GROUP BY; SQLite and PostgreSQL refuse the query itself.
  test.runIf(driver === 'mysql')('paginate counts a query with a having on an aggregate alias', async () => {
    const page = await users().withCount('orders').having('orders_count', '>', 0).paginate(1, ['*'], 'page', 1)
    expect(page.total()).toBe(2)
    expect(page.items().map((user) => user.name)).toEqual(['Ann'])
    expect(await users().withCount('orders').having('orders_count', '>', 0).count()).toBe(2)
  })

  test("a global scope's with() eager-loads", async () => {
    const scoped = await AggEagerUser.query().orderBy('id').get()
    expect(scoped.all().map((user) => user.relationLoaded('orders'))).toEqual([true, true, true])
    expect(scoped.first()!.getRelation('orders').count()).toBe(2)
    const without = await AggEagerUser.query().withoutGlobalScope('with_orders').orderBy('id').get()
    expect(without.first()!.relationLoaded('orders')).toBe(false)
  })

  test('withExists() is a boolean on every driver; withCount() still counts', async () => {
    const all = await users().withExists('orders').withCount('orders').get()
    expect(all.map((user) => user.getAttribute('orders_exists')).all()).toEqual([true, true, false])
    expect(all.map((user) => Number(user.getAttribute('orders_count'))).all()).toEqual([2, 1, 0])
    expect(all.first()!.toArray()).toMatchObject({ orders_exists: true })
  })

  test("a global scope's withExists() is a boolean too", async () => {
    const all = await AggScopedUser.query().orderBy('id').get()
    expect(all.map((user) => user.getAttribute('orders_exists')).all()).toEqual([true, true, false])
  })

  test('aliases, constraints, expressions and several relations', async () => {
    const big = await column(users().withSum({ 'orders as big_total': (query) => query.where('price', '>', 15) }, 'price'), 'big_total')
    expect(big.map(amount)).toEqual([20, null, null])
    expect((await column(users().withSum('orders', raw('price * qty')), 'orders_sum_price_qty')).map(amount)).toEqual([50.5, 21, null])
    expect((await column(users().withAggregate('orders', 'qty', 'sum'), 'orders_sum_qty')).map(amount)).toEqual([3, 4, null])
    const both = (await users().withSum(['orders', 'orders as again'], 'qty').get()).first()!
    expect([amount(both.getAttribute('orders_sum_qty')), amount(both.getAttribute('again'))]).toEqual([3, 3])
    const first = (await AggUser.withSum('orders', 'qty').withAvg('orders', 'qty').withMin('orders', 'qty').withMax('orders', 'qty')
      .withExists('orders').orderBy('id').first())!
    expect([first.name, amount(first.getAttribute('orders_max_qty')), first.getAttribute('orders_exists')]).toEqual(['Ann', 2, true])
    expect((await AggUser.withExists('orders').withAvg('orders', 'qty').orderBy('id').get()).count()).toBe(3)
  })

  test('withCasts() casts the selected values; mergeCasts() adds casts to one model', async () => {
    const all = await users().withSum('orders', 'price').withCasts({ orders_sum_price: 'float' }).get()
    expect(all.map((user) => user.getAttribute('orders_sum_price')).all()).toEqual([30.5, 5.25, null])
    const one = (await AggUser.find(ann.id))!.mergeCasts({ id: 'string' })
    expect(one.getAttribute('id')).toBe(String(ann.id))
  })

  test('loadSum(), loadAvg(), loadMin(), loadMax(), loadExists() and loadAggregate() on a collection: one query each', async () => {
    const all = await users().get()
    t.queries()
    await all.loadSum('orders', 'price')
    await all.loadAvg('orders', 'qty')
    await all.loadMin('orders', 'price')
    await all.loadMax('orders', 'price')
    await all.loadExists('orders')
    await all.loadAggregate('orders', 'qty', 'sum')
    await all.loadCount('orders')
    expect(t.queries()).toHaveLength(7)
    expect(all.map((user) => amount(user.getAttribute('orders_sum_price'))).all()).toEqual([30.5, 5.25, null])
    expect(all.map((user) => amount(user.getAttribute('orders_avg_qty'))).all()).toEqual([1.5, 4, null])
    expect(all.map((user) => amount(user.getAttribute('orders_min_price'))).all()).toEqual([10.5, 5.25, null])
    expect(all.map((user) => amount(user.getAttribute('orders_max_price'))).all()).toEqual([20, 5.25, null])
    expect(all.map((user) => user.getAttribute('orders_exists')).all()).toEqual([true, true, false])
    expect(all.map((user) => amount(user.getAttribute('orders_sum_qty'))).all()).toEqual([3, 4, null])
    expect(all.map((user) => Number(user.getAttribute('orders_count'))).all()).toEqual([2, 1, 0])
    expect(all.first()!.isDirty()).toBe(false)
    expect(await new EloquentCollection<AggUser>().loadSum('orders', 'qty')).toBeInstanceOf(EloquentCollection)
  })

  test('the same on one model', async () => {
    await cat.loadExists('orders')
    expect(cat.getAttribute('orders_exists')).toBe(false)
    await ann.loadSum('orders', 'qty')
    await ann.loadAggregate('orders', 'price', 'min')
    await bob.loadMax({ 'orders as most': (query) => query.where('qty', '>', 1) }, 'qty')
    expect([amount(ann.getAttribute('orders_sum_qty')), amount(ann.getAttribute('orders_min_price')), amount(bob.getAttribute('most'))]).toEqual([3, 10.5, 4])
    await ann.loadAvg('orders', 'qty')
    await ann.loadMin('orders', 'qty')
    expect([amount(ann.getAttribute('orders_avg_qty')), amount(ann.getAttribute('orders_min_qty'))]).toEqual([1.5, 1])
  })
})

class SelfPerson extends Model {
  declare id: number
  declare name: string
  protected override table = 'self_people'
  protected override fillable = ['name', 'parent_id', 'age']
  override timestamps = false

  children() {
    return this.hasMany(SelfPerson, 'parent_id')
  }

  parent() {
    return this.belongsTo(SelfPerson, 'parent_id')
  }

  followers() {
    return this.belongsToMany(SelfPerson, 'self_follows', 'followed_id', 'follower_id')
  }

  /** The people this one follows: to the parent's own table, through the follows. */
  followings() {
    return this.hasManyThrough(SelfPerson, SelfFollow, 'follower_id', 'id', 'id', 'followed_id')
  }

  /** The posts of this one's children: through the parent's own table. */
  childrenPosts() {
    return this.hasManyThrough(SelfPost, SelfPerson, 'parent_id', 'person_id')
  }

  /** The children of this one's children: the related, through and parent tables are one. */
  grandchildren() {
    return this.hasManyThrough(SelfPerson, SelfPerson, 'parent_id', 'parent_id')
  }
}

class SelfPost extends Model {
  protected override table = 'self_posts'
  protected override fillable = ['person_id', 'title']
  override timestamps = false
}

class SelfFollow extends Model {
  protected override table = 'self_follows'
  override timestamps = false
}

/** A soft-deleting family: a deleted parent hides its children from the grandparent's grandchildren(). */
class SoftPerson extends Model {
  declare id: number
  declare name: string
  protected override table = 'soft_self_people'
  protected override fillable = ['name', 'parent_id']
  protected override softDeletes = true
  override timestamps = false

  grandchildren() {
    return this.hasManyThrough(SoftPerson, SoftPerson, 'parent_id', 'parent_id')
  }
}

const names = (people: Iterable<SelfPerson>) => [...people].map((person) => person.name).sort()

describeEachDriver('self-referencing relations', (driver, config) => {
  let t: TestDatabase

  beforeAll(async () => {
    t = useDatabase(driver, config())
    await t.schema.dropIfExists('self_follows')
    await t.schema.dropIfExists('self_people')
    await t.schema.create('self_people', (table) => {
      table.id()
      table.string('name')
      table.unsignedBigInteger('parent_id').nullable()
      table.integer('age').default(0)
    })
    await t.schema.create('self_follows', (table) => {
      table.unsignedBigInteger('follower_id')
      table.unsignedBigInteger('followed_id')
    })
    await t.schema.dropIfExists('self_posts')
    await t.schema.create('self_posts', (table) => {
      table.id()
      table.unsignedBigInteger('person_id')
      table.string('title')
    })
    await t.schema.dropIfExists('soft_self_people')
    await t.schema.create('soft_self_people', (table) => {
      table.id()
      table.string('name')
      table.unsignedBigInteger('parent_id').nullable()
      table.softDeletes()
    })
  })
  afterAll(async () => {
    await t.schema.dropIfExists('self_follows')
    await t.schema.dropIfExists('self_people')
    await t.schema.dropIfExists('self_posts')
    await t.schema.dropIfExists('soft_self_people')
    await t.close()
  })

  beforeEach(async () => {
    await t.db.table('self_follows').delete()
    await t.db.table('self_people').delete()
    const a = await SelfPerson.create({ name: 'A', age: 40 })
    const b = await SelfPerson.create({ name: 'B', parent_id: a.id, age: 10 })
    await t.db.table('self_follows').insert({ follower_id: a.id, followed_id: b.id })
  })

  test('has, doesntHave and whereHas compare the inner table under its own alias', async () => {
    expect(names(await SelfPerson.query().has('children').get())).toEqual(['A'])
    expect(names(await SelfPerson.query().has('parent').get())).toEqual(['B'])
    expect(names(await SelfPerson.query().doesntHave('children').get())).toEqual(['B'])
    expect(names(await SelfPerson.query().has('followers').get())).toEqual(['B'])
    expect(names(await SelfPerson.query().whereHas('children', (q) => q.where('name', 'B')).get())).toEqual(['A'])
  })

  test('withCount, withSum and withExists count the related rows, not the row itself', async () => {
    const people = await SelfPerson.query().withCount('children').withSum('children', 'age').withExists('followers').orderBy('name').get()
    expect([...people].map((p) => [p.name, Number(p.getAttribute('children_count')), amount(p.getAttribute('children_sum_age')), p.getAttribute('followers_exists')])).toEqual([
      ['A', 1, 10, false],
      ['B', 0, null, true],
    ])
  })

  /** A → B → C, B with two posts, A following B. */
  const family = async () => {
    await t.db.table('self_posts').delete()
    const [a, b] = [...(await SelfPerson.query().orderBy('name').get())] as [SelfPerson, SelfPerson]
    const c = await SelfPerson.create({ name: 'C', parent_id: b.id })
    await SelfPost.create({ person_id: b.id, title: 'One' })
    await SelfPost.create({ person_id: b.id, title: 'Two' })
    return { a, b, c }
  }
  const counts = async (relation: string) =>
    [...(await SelfPerson.query().withCount(relation).orderBy('name').get())].map((p) => [p.name, Number(p.getAttribute(`${relation.replace(/[A-Z]/g, (l) => `_${l.toLowerCase()}`)}_count`))])

  test("has and withCount on a hasManyThrough to the parent's own table", async () => {
    await family()
    expect(names(await SelfPerson.query().has('followings').get())).toEqual(['A'])
    expect(await counts('followings')).toEqual([['A', 1], ['B', 0], ['C', 0]])
    expect(names(await SelfPerson.query().whereDoesntHave('followings').get())).toEqual(['B', 'C'])
  })

  test("has and withCount on a hasManyThrough through the parent's own table", async () => {
    await family()
    expect(names(await SelfPerson.query().has('childrenPosts').get())).toEqual(['A'])
    expect(await counts('childrenPosts')).toEqual([['A', 2], ['B', 0], ['C', 0]])
  })

  test('a grandchildren hasManyThrough: get, eager load, has and withCount', async () => {
    const { a } = await family()
    const grandchildren = await a.grandchildren().get()
    expect(names(grandchildren)).toEqual(['C'])
    const loaded = [...(await SelfPerson.query().with('grandchildren').orderBy('name').get())]
    expect(loaded.map((p) => [p.name, names(p.getRelation('grandchildren') as Iterable<SelfPerson>)])).toEqual([['A', ['C']], ['B', []], ['C', []]])
    expect(names(await SelfPerson.query().has('grandchildren').get())).toEqual(['A'])
    expect(await counts('grandchildren')).toEqual([['A', 1], ['B', 0], ['C', 0]])
    for (const model of [...grandchildren, ...loaded.flatMap((p) => [...(p.getRelation('grandchildren') as Iterable<SelfPerson>)])]) {
      expect(Object.keys(model.getAttributes())).not.toContain('laravel_through_key')
    }
  })

  test('an eager limit on grandchildren limits each grandparent', async () => {
    const { b, c } = await family()
    await SelfPerson.create({ name: 'D', parent_id: b.id })
    await SelfPerson.create({ name: 'E', parent_id: c.id })
    const people = [...(await SelfPerson.query().with({ grandchildren: (query) => query.orderBy('self_people.id', 'desc').limit(1) }).orderBy('name').get())]
    expect(people.map((p) => [p.name, names(p.getRelation('grandchildren') as Iterable<SelfPerson>)])).toEqual([
      ['A', ['D']],
      ['B', ['E']],
      ['C', []],
      ['D', []],
      ['E', []],
    ])
    for (const person of people) {
      for (const child of person.getRelation('grandchildren') as Iterable<SelfPerson>) expect(Object.keys(child.getAttributes()).filter((key) => key.startsWith('oriel_') || key === 'laravel_through_key')).toEqual([])
    }
  })

  test('a soft-deleted through model hides its children, read under its alias', async () => {
    await t.db.table('soft_self_people').delete()
    const grandparent = await SoftPerson.create({ name: 'G' })
    const parent = await SoftPerson.create({ name: 'P', parent_id: grandparent.id })
    await SoftPerson.create({ name: 'K', parent_id: parent.id })
    expect([...(await grandparent.grandchildren().get())].map((p) => p.name)).toEqual(['K'])
    await parent.delete()
    expect([...(await grandparent.grandchildren().get())]).toEqual([])
    expect([...(await SoftPerson.query().has('grandchildren').get())]).toEqual([])
    const [withCount] = [...(await SoftPerson.query().withCount('grandchildren').where('name', 'G').get())]
    expect(Number(withCount!.getAttribute('grandchildren_count'))).toBe(0)
  })

  test('a constraint on the qualified table still applies', async () => {
    const found = await SelfPerson.query()
      .whereHas('children', (q) => q.where(q.getModel().qualifyColumn('name'), 'B'))
      .get()
    expect(names(found)).toEqual(['A'])
  })
})
