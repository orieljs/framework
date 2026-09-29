import { Connection, raw } from '@orieljs/database'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { describeEachDriver, idColumn, q } from './support/drivers'

describeEachDriver('query builder', (driver, config) => {
  let db: Connection

  beforeAll(async () => {
    db = new Connection(driver, config())
    await db.statement(`drop table if exists ${q(driver, 'qb_posts')}`)
    await db.statement(`drop table if exists ${q(driver, 'qb_users')}`)
    await db.statement(
      `create table ${q(driver, 'qb_users')} (${idColumn(driver)}, ${q(driver, 'name')} varchar(255) not null, ` +
        `${q(driver, 'email')} varchar(255) not null unique, ${q(driver, 'votes')} integer not null default 0, ` +
        `${q(driver, 'active')} ${driver === 'pgsql' ? 'boolean' : 'tinyint(1)'} not null default ${driver === 'pgsql' ? 'false' : '0'}, ` +
        `${q(driver, 'deleted_at')} ${driver === 'pgsql' ? 'timestamp(0)' : 'datetime'} null)`,
    )
    await db.statement(
      `create table ${q(driver, 'qb_posts')} (${idColumn(driver)}, ${q(driver, 'user_id')} bigint not null, ${q(driver, 'title')} varchar(255) not null)`,
    )
  })
  afterAll(async () => {
    await db.statement(`drop table if exists ${q(driver, 'qb_posts')}`)
    await db.statement(`drop table if exists ${q(driver, 'qb_users')}`)
    await db.disconnect()
  })
  beforeEach(async () => {
    await db.table('qb_posts').truncate()
    await db.table('qb_users').truncate()
    await db.table('qb_users').insert([
      { name: 'Taylor', email: 'taylor@example.com', votes: 10, active: true, deleted_at: null },
      { name: 'Abigail', email: 'abigail@example.com', votes: 5, active: false, deleted_at: null },
      { name: 'Dayle', email: 'dayle@example.com', votes: 1, active: true, deleted_at: new Date(Date.UTC(2026, 0, 1)) },
    ])
  })

  const users = () => db.table<{ id: number; name: string; email: string; votes: number }>('qb_users')

  test('get, first, find, value and pluck', async () => {
    const all = await users().orderBy('id').get()
    expect(all.count()).toBe(3)
    expect(all.all().map((u) => u.name)).toEqual(['Taylor', 'Abigail', 'Dayle'])
    expect((await users().where('name', 'Abigail').first())?.email).toBe('abigail@example.com')
    expect(await users().where('name', 'Nobody').first()).toBeUndefined()
    const taylor = (await users().where('name', 'Taylor').first())!
    expect((await users().find(taylor.id))?.name).toBe('Taylor')
    expect(await users().where('votes', '>', 7).value('name')).toBe('Taylor')
    expect((await users().orderBy('votes').pluck('qb_users.name')).all()).toEqual(['Dayle', 'Abigail', 'Taylor'])
  })

  test('where variants filter as in Laravel', async () => {
    const names = async (query: ReturnType<typeof users>) => (await query.orderBy('name').pluck<string>('name')).all()
    expect(await names(users().where('active', true))).toEqual(['Dayle', 'Taylor'])
    expect(await names(users().where((w) => w.where('votes', '>', 7).orWhere('name', 'Dayle')))).toEqual(['Dayle', 'Taylor'])
    expect(await names(users().whereNot((w) => w.where('votes', '>', 7)))).toEqual(['Abigail', 'Dayle'])
    expect(await names(users().whereNull('deleted_at'))).toEqual(['Abigail', 'Taylor'])
    expect(await names(users().whereNotNull('deleted_at'))).toEqual(['Dayle'])
    expect(await names(users().whereIn('votes', [1, 5]))).toEqual(['Abigail', 'Dayle'])
    expect(await names(users().whereIn('votes', []))).toEqual([])
    expect(await names(users().whereNotIn('votes', []))).toEqual(['Abigail', 'Dayle', 'Taylor'])
    expect(await names(users().whereBetween('votes', [2, 10]))).toEqual(['Abigail', 'Taylor'])
    expect(await names(users().where('name', 'like', 'ta%').orWhere('name', 'like', 'Ta%'))).toEqual(['Taylor'])
    expect(await names(users().whereRaw(`${q(driver, 'votes')} * 2 = ?`, [10]))).toEqual(['Abigail'])
    expect(await names(users().where({ active: false, votes: 5 }))).toEqual(['Abigail'])
  })

  test('joins, exists subqueries, grouping and having', async () => {
    const taylor = (await users().where('name', 'Taylor').first())!
    const abigail = (await users().where('name', 'Abigail').first())!
    await db.table('qb_posts').insert([
      { user_id: taylor.id, title: 'One' },
      { user_id: taylor.id, title: 'Two' },
      { user_id: abigail.id, title: 'Three' },
    ])
    const joined = await db
      .table('qb_posts')
      .join('qb_users', 'qb_users.id', '=', 'qb_posts.user_id')
      .select('qb_posts.title', 'qb_users.name as author')
      .orderBy('qb_posts.id')
      .get()
    expect(joined.all()).toEqual([
      { title: 'One', author: 'Taylor' },
      { title: 'Two', author: 'Taylor' },
      { title: 'Three', author: 'Abigail' },
    ])
    const withPosts = await users()
      .whereExists((sub) => sub.from('qb_posts').whereColumn('qb_posts.user_id', 'qb_users.id'))
      .orderBy('name')
      .pluck('name')
    expect(withPosts.all()).toEqual(['Abigail', 'Taylor'])
    const prolific = await db
      .table('qb_posts')
      .select('user_id')
      .selectRaw('count(*) as total')
      .groupBy('user_id')
      .havingRaw('count(*) > ?', [1])
      .get()
    expect(prolific.all().map((row) => Number(row.total))).toEqual([2])
  })

  test('aggregates and exists', async () => {
    expect(await users().count()).toBe(3)
    expect(await users().where('active', true).count()).toBe(2)
    expect(await users().orderBy('name').limit(1).count()).toBe(3)
    expect(Number(await users().max('votes'))).toBe(10)
    expect(Number(await users().min('votes'))).toBe(1)
    expect(await users().sum('votes')).toBe(16)
    expect(await users().whereIn('votes', [5, 10]).avg('votes')).toBe(7.5)
    expect(await users().distinct().select('active').count()).toBe(2)
    expect(await users().where('votes', '>', 100).exists()).toBe(false)
    expect(await users().where('votes', '>', 5).exists()).toBe(true)
    expect(await users().where('votes', '>', 100).doesntExist()).toBe(true)
  })

  test('sum/avg over a distinct or grouped query target the real column, not *', async () => {
    expect(await users().distinct().sum('votes')).toBe(16)
    const taylor = (await users().where('name', 'Taylor').first())!
    const abigail = (await users().where('name', 'Abigail').first())!
    await db.table('qb_posts').insert([
      { user_id: taylor.id, title: 'One' },
      { user_id: taylor.id, title: 'Two' },
      { user_id: abigail.id, title: 'Three' },
    ])
    const averagePostsPerUser = await db.table('qb_posts').select('user_id').selectRaw('count(*) as total').groupBy('user_id').avg('total')
    expect(Number(averagePostsPerUser)).toBe(1.5)
  })

  test('insertGetId, insertOrIgnore, update, increment and delete', async () => {
    const id = await users().insertGetId({ name: 'Jess', email: 'jess@example.com' })
    expect(typeof id).toBe('number')
    expect((await users().find(id))?.name).toBe('Jess')
    expect(await users().insertOrIgnore([{ name: 'Dup', email: 'jess@example.com' }, { name: 'New', email: 'new@example.com' }])).toBe(1)
    expect(await users().where('name', 'Jess').update({ votes: 3 })).toBe(1)
    expect(await users().where('name', 'Jess').increment('votes', 2, { name: 'Jessica' })).toBe(1)
    expect(await users().where('name', 'Jessica').value('votes')).toBe(5)
    await users().where('name', 'Jessica').decrement('votes')
    expect(await users().where('name', 'Jessica').value('votes')).toBe(4)
    expect(await users().where('votes', '<', 2).delete()).toBe(2) // Dayle (1) and New (0)
    expect(await users().count()).toBe(3)
  })

  test('insertOrIgnore of a duplicate inserts nothing and leaves the surrounding transaction usable', async () => {
    await db.transaction(async (trx) => {
      expect(await trx.table('qb_users').insertOrIgnore({ name: 'Dup', email: 'taylor@example.com' })).toBe(0)
      expect(await trx.table('qb_users').where('email', 'taylor@example.com').value('name')).toBe('Taylor')
    })
  })

  test('upsert inserts new rows and updates existing ones by the unique key', async () => {
    await users().upsert(
      [
        { name: 'Taylor Otwell', email: 'taylor@example.com', votes: 99 },
        { name: 'Mohamed', email: 'mohamed@example.com', votes: 7 },
      ],
      ['email'],
      ['name', 'votes'],
    )
    expect(await users().where('email', 'taylor@example.com').value('name')).toBe('Taylor Otwell')
    expect(await users().where('email', 'taylor@example.com').value('votes')).toBe(99)
    expect(await users().where('email', 'mohamed@example.com').value('votes')).toBe(7)
    expect(await users().count()).toBe(4)
  })

  test('updateOrInsert', async () => {
    await users().updateOrInsert({ email: 'taylor@example.com' }, { votes: 50 })
    await users().updateOrInsert({ email: 'new@example.com' }, { name: 'New' })
    expect(await users().where('email', 'taylor@example.com').value('votes')).toBe(50)
    expect(await users().where('email', 'new@example.com').value('name')).toBe('New')
  })

  test('truncate resets the table and its auto-increment', async () => {
    await users().truncate()
    expect(await users().count()).toBe(0)
    expect(await users().insertGetId({ name: 'First', email: 'first@example.com' })).toBe(1)
  })

  test('raw expressions and booleans round-trip', async () => {
    const row = await users().select('name', raw(`${q(driver, 'votes')} + 1 as next_votes`)).where('name', 'Taylor').first()
    expect(Number((row as Record<string, unknown>).next_votes)).toBe(11)
    expect(Boolean(await users().where('name', 'Taylor').value('active'))).toBe(true)
  })

  test('mutations inside a rolled-back transaction disappear', async () => {
    await db
      .transaction(async (connection) => {
        await connection.table('qb_users').delete()
        expect(await connection.table('qb_users').count()).toBe(0)
        throw new Error('undo')
      })
      .catch(() => undefined)
    expect(await users().count()).toBe(3)
  })
})
