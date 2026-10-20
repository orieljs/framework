import { Model, raw, type ModelBuilder } from '@orieljs/database'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { compileOnly, describeEachDriver } from './support/drivers'
import { useDatabase, type TestDatabase } from './support/models'

const sqlite = compileOnly('sqlite')
const pg = compileOnly('pgsql')
const mysql = compileOnly('mysql')

describe('date where clauses compile per driver (Laravel 12 grammars)', () => {
  test('whereDate(): date() on MySQL, ::date on Postgres, strftime on SQLite', () => {
    expect(mysql.table('posts').whereDate('created_at', '2026-01-05').toSql()).toBe('select * from `posts` where date(`created_at`) = ?')
    expect(pg.table('posts').whereDate('created_at', '2026-01-05').toSql()).toBe('select * from "posts" where "created_at"::date = $1')
    expect(sqlite.table('posts').whereDate('created_at', '2026-01-05').toSql()).toBe(
      `select * from "posts" where strftime('%Y-%m-%d', "created_at") = cast(? as text)`,
    )
  })

  test('whereTime(), whereDay(), whereMonth() and whereYear() with an operator', () => {
    const build = (c: typeof sqlite) =>
      c.table('posts').whereTime('created_at', '>=', '09:30:00').whereDay('created_at', '<', 15).whereMonth('created_at', '!=', 2).whereYear('created_at', '>', 2025)
    expect(build(mysql).toSql()).toBe(
      'select * from `posts` where time(`created_at`) >= ? and day(`created_at`) < ? and month(`created_at`) != ? and year(`created_at`) > ?',
    )
    expect(build(pg).toSql()).toBe(
      'select * from "posts" where "created_at"::time >= $1 and extract(day from "created_at") < $2 and extract(month from "created_at") != $3 and extract(year from "created_at") > $4',
    )
    expect(build(sqlite).toSql()).toBe(
      `select * from "posts" where strftime('%H:%M:%S', "created_at") >= cast(? as text) and strftime('%d', "created_at") < cast(? as text) ` +
        `and strftime('%m', "created_at") != cast(? as text) and strftime('%Y', "created_at") > cast(? as text)`,
    )
  })

  test('values: a Date is read in UTC, days and months are zero-padded, numbers are sent as text, expressions pass through', () => {
    const at = new Date(Date.UTC(2026, 2, 7, 23, 5, 9))
    const query = sqlite.table('posts').whereDate('a', at).whereTime('a', at).whereDay('a', at).whereMonth('a', at).whereYear('a', at)
    expect(query.getBindings()).toEqual(['2026-03-07', '23:05:09', '07', '03', '2026'])
    expect(sqlite.table('posts').whereDay('a', 5).whereMonth('a', '9').whereDay('a', '12').whereYear('a', 2026).getBindings()).toEqual(['05', '09', '12', '2026'])
    expect(sqlite.table('posts').whereDate('a', raw("date('now')")).toSql()).toBe(
      `select * from "posts" where strftime('%Y-%m-%d', "a") = cast(date('now') as text)`,
    )
  })

  test('the or variants join with or; operators are whitelisted', () => {
    const query = mysql.table('posts').whereDate('a', '2026-01-01').orWhereDate('a', '>', '2026-02-01').orWhereTime('a', '12:00:00')
      .orWhereDay('a', 1).orWhereMonth('a', 1).orWhereYear('a', 2020)
    expect(query.toSql()).toBe(
      'select * from `posts` where date(`a`) = ? or date(`a`) > ? or time(`a`) = ? or day(`a`) = ? or month(`a`) = ? or year(`a`) = ?',
    )
    expect(() => sqlite.table('posts').whereDate('a', '; drop', '2026-01-01')).toThrow('Illegal operator [; drop].')
  })
})

class DatePost extends Model {
  declare id: number
  declare title: string
  protected override table = 'where_date_posts'
  protected override fillable = ['title', 'published_at']
  protected override casts = { published_at: 'datetime' } as const
}

describeEachDriver('date where clauses', (driver, config) => {
  let t: TestDatabase

  beforeAll(async () => {
    t = useDatabase(driver, config())
    await t.schema.dropIfExists('where_date_posts')
    await t.schema.create('where_date_posts', (table) => {
      table.id()
      table.string('title')
      table.dateTime('published_at').nullable()
      table.timestamps()
    })
  })
  afterAll(async () => {
    await t.schema.dropIfExists('where_date_posts')
    await t.close()
  })
  beforeEach(async () => {
    await t.db.table('where_date_posts').truncate()
    for (const [title, at] of [
      ['new year', Date.UTC(2026, 0, 1, 0, 0, 0)],
      ['morning', Date.UTC(2026, 0, 5, 9, 15, 0)],
      ['evening', Date.UTC(2026, 0, 5, 21, 40, 30)],
      ['march', Date.UTC(2026, 2, 5, 12, 0, 0)],
      ['last year', Date.UTC(2025, 11, 31, 23, 59, 59)],
    ] as const) {
      await DatePost.create({ title, published_at: new Date(at) })
    }
  })

  const titles = async (query: ModelBuilder<typeof DatePost>) => (await query.orderBy('id').pluck<string>('title')).all()

  test('whereDate() matches the day, whatever the time', async () => {
    expect(await titles(DatePost.whereDate('published_at', '2026-01-05'))).toEqual(['morning', 'evening'])
    expect(await titles(DatePost.whereDate('published_at', new Date(Date.UTC(2026, 0, 5, 3))))).toEqual(['morning', 'evening'])
    expect(await titles(DatePost.query().whereDate('published_at', '<', '2026-01-05'))).toEqual(['new year', 'last year'])
  })

  test('whereTime() compares the time of day', async () => {
    expect(await titles(DatePost.whereTime('published_at', '>=', '12:00:00'))).toEqual(['evening', 'march', 'last year'])
    expect(await titles(DatePost.whereTime('published_at', '09:15:00'))).toEqual(['morning'])
  })

  test('whereDay(), whereMonth() and whereYear() compare one part', async () => {
    expect(await titles(DatePost.whereDay('published_at', 5))).toEqual(['morning', 'evening', 'march'])
    expect(await titles(DatePost.whereMonth('published_at', 1))).toEqual(['new year', 'morning', 'evening'])
    expect(await titles(DatePost.whereMonth('published_at', '>', 1).whereYear('published_at', 2026))).toEqual(['march'])
    expect(await titles(DatePost.whereYear('published_at', '<', 2026))).toEqual(['last year'])
  })

  test('the or variants, through a relation-free builder and inside a group', async () => {
    expect(await titles(DatePost.whereYear('published_at', 2025).orWhereDate('published_at', '2026-03-05'))).toEqual(['march', 'last year'])
    const query = DatePost.where('title', '!=', 'evening').where((q) => q.whereDay('published_at', 1).orWhereDay('published_at', 5))
    expect(await titles(query)).toEqual(['new year', 'morning', 'march'])
    expect(await DatePost.query().whereMonth('published_at', 3).orWhereMonth('published_at', 12).count()).toBe(2)
    expect((await t.db.table('where_date_posts').whereDate('published_at', '2026-01-01').orWhereTime('published_at', '23:59:59').orderBy('id').pluck('title')).all()).toEqual(['new year', 'last year'])
  })
})
