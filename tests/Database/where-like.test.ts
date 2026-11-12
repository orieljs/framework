import { Model, raw, type ModelBuilder } from '@orieljs/database'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { compileOnly, describeEachDriver } from './support/drivers'
import { useDatabase, type TestDatabase } from './support/models'

const sqlite = compileOnly('sqlite')
const pg = compileOnly('pgsql')
const mysql = compileOnly('mysql')

describe('whereLike() compiles per driver (Laravel 12 grammars)', () => {
  test('case-insensitive by default: ilike on Postgres (the column as text), like on MySQL and SQLite', () => {
    expect(pg.table('posts').whereLike('title', '%a%').toSql()).toBe('select * from "posts" where "title"::text ilike $1')
    expect(mysql.table('posts').whereLike('title', '%a%').toSql()).toBe('select * from `posts` where `title` like ?')
    expect(sqlite.table('posts').whereLike('title', '%a%').toSql()).toBe('select * from "posts" where "title" like ?')
    expect(sqlite.table('posts').whereLike('title', '%a%').getBindings()).toEqual(['%a%'])
  })

  test('case-sensitive: like on Postgres, like binary on MySQL, glob on SQLite', () => {
    expect(pg.table('posts').whereLike('title', '%a%', true).toSql()).toBe('select * from "posts" where "title"::text like $1')
    expect(mysql.table('posts').whereLike('title', '%a%', true).toSql()).toBe('select * from `posts` where `title` like binary ?')
    expect(sqlite.table('posts').whereLike('title', '%a%', true).toSql()).toBe('select * from "posts" where "title" glob ?')
  })

  test("SQLite's glob gets the pattern translated: % and _ become * and ?, a literal * or ? is bracketed", () => {
    expect(sqlite.table('posts').whereLike('title', 'a*b?c%d_e', true).getBindings()).toEqual(['a[*]b[?]c*d?e'])
    expect(pg.table('posts').whereLike('title', 'a*b?c%d_e', true).getBindings()).toEqual(['a*b?c%d_e'])
    expect(sqlite.table('posts').whereLike('title', 'a*b?c%d_e').getBindings()).toEqual(['a*b?c%d_e'])
  })

  test('whereNotLike, orWhereLike and orWhereNotLike', () => {
    const build = (c: typeof sqlite) =>
      c.table('posts').where('id', '>', 1).whereNotLike('title', 'a%').orWhereLike('title', 'b%', true).orWhereNotLike('body', 'c%', true)
    expect(build(sqlite).toSql()).toBe('select * from "posts" where "id" > ? and "title" not like ? or "title" glob ? or "body" not glob ?')
    expect(build(pg).toSql()).toBe('select * from "posts" where "id" > $1 and "title"::text not ilike $2 or "title"::text like $3 or "body"::text not like $4')
    expect(build(mysql).toSql()).toBe('select * from `posts` where `id` > ? and `title` not like ? or `title` like binary ? or `body` not like binary ?')
    expect(build(sqlite).getBindings()).toEqual([1, 'a%', 'b*', 'c*'])
  })

  test('inside a nested group, and on an expression', () => {
    expect(sqlite.table('posts').where((q) => q.whereLike('title', '%a%').orWhereLike('body', '%a%')).toSql()).toBe(
      'select * from "posts" where ("title" like ? or "body" like ?)',
    )
    expect(pg.table('posts').whereLike(raw('lower(title)'), '%a%').toSql()).toBe('select * from "posts" where lower(title)::text ilike $1')
  })
})

class LikeUser extends Model {
  declare id: number
  protected override table = 'like_users'
  protected override fillable = ['name']

  posts() {
    return this.hasMany(LikePost, 'user_id')
  }
}

class LikePost extends Model {
  declare id: number
  declare title: string
  protected override table = 'like_posts'
  protected override fillable = ['user_id', 'title', 'views']
}

describeEachDriver('whereLike()', (driver, config) => {
  let t: TestDatabase
  let ann: LikeUser

  beforeAll(async () => {
    t = useDatabase(driver, config())
    await t.schema.dropIfExists('like_posts')
    await t.schema.dropIfExists('like_users')
    await t.schema.create('like_users', (table) => {
      table.id()
      table.string('name')
      table.timestamps()
    })
    await t.schema.create('like_posts', (table) => {
      table.id()
      table.unsignedBigInteger('user_id')
      table.string('title')
      table.integer('views')
      table.timestamps()
    })
  })
  afterAll(async () => {
    await t.schema.dropIfExists('like_posts')
    await t.schema.dropIfExists('like_users')
    await t.close()
  })
  beforeEach(async () => {
    await t.db.table('like_posts').truncate()
    await t.db.table('like_users').truncate()
    ann = await LikeUser.create({ name: 'Ann' })
    const bob = await LikeUser.create({ name: 'Bob' })
    for (const [user, title, views] of [
      [ann, 'Hello World', 120],
      [ann, 'hello there', 15],
      [bob, 'Goodbye', 1],
      [bob, 'a*b', 0],
      [bob, 'axb', 0],
    ] as const) {
      await LikePost.create({ user_id: user.id, title, views })
    }
  })

  const titles = async (query: ModelBuilder<typeof LikePost>) => (await query.orderBy('id').pluck<string>('title')).all()

  test("where(column, 'like', value) works on a bigint column", async () => {
    expect(await titles(LikePost.query().where('views', 'like', '1%'))).toEqual(['Hello World', 'hello there', 'Goodbye'])
  })

  test('case-insensitive by default; the caller writes the %', async () => {
    expect(await titles(LikePost.query().whereLike('title', '%HELLO%'))).toEqual(['Hello World', 'hello there'])
    expect(await titles(LikePost.query().whereLike('title', 'hello'))).toEqual([])
  })

  test('case-sensitive when asked', async () => {
    expect(await titles(LikePost.query().whereLike('title', '%hello%', true))).toEqual(['hello there'])
    expect(await titles(LikePost.query().whereLike('title', 'Hello%', true))).toEqual(['Hello World'])
  })

  test('_ matches one character; * is literal in every driver, case-sensitive or not', async () => {
    expect(await titles(LikePost.query().whereLike('title', 'a_b'))).toEqual(['a*b', 'axb'])
    expect(await titles(LikePost.query().whereLike('title', 'a_b', true))).toEqual(['a*b', 'axb'])
    expect(await titles(LikePost.query().whereLike('title', 'a*b', true))).toEqual(['a*b'])
    expect(await titles(LikePost.query().whereLike('title', 'a*b'))).toEqual(['a*b'])
  })

  test('whereNotLike, orWhereLike and orWhereNotLike', async () => {
    expect(await titles(LikePost.query().whereNotLike('title', '%hello%'))).toEqual(['Goodbye', 'a*b', 'axb'])
    expect(await titles(LikePost.query().whereNotLike('title', '%hello%', true))).toEqual(['Hello World', 'Goodbye', 'a*b', 'axb'])
    expect(await titles(LikePost.query().where('views', '>', 100).orWhereLike('title', 'GOOD%'))).toEqual(['Hello World', 'Goodbye'])
    expect(await titles(LikePost.query().where('views', '>', 100).orWhereLike('title', 'GOOD%', true))).toEqual(['Hello World'])
    expect(await titles(LikePost.query().whereLike('title', 'a%').orWhereNotLike('title', '%o%'))).toEqual(['a*b', 'axb'])
    expect(await titles(LikePost.query().where('views', 120).orWhereNotLike('title', '%e%'))).toEqual(['Hello World', 'a*b', 'axb'])
  })

  test('a number column is compared as text (Postgres casts it)', async () => {
    expect(await titles(LikePost.query().whereLike('views', '1%'))).toEqual(['Hello World', 'hello there', 'Goodbye'])
  })

  test('Model statics, relations, and the search pattern with when()', async () => {
    expect(await titles(LikePost.whereLike('title', '%world'))).toEqual(['Hello World'])
    expect(await titles(LikePost.whereNotLike('title', '%o%'))).toEqual(['a*b', 'axb'])
    expect((await ann.posts().whereLike('title', 'HELLO T%').pluck<string>('title')).all()).toEqual(['hello there'])
    const search = (term: string | undefined) => LikePost.when(term, (query, q) => query.whereLike('title', `%${q}%`))
    expect(await titles(search('bye'))).toEqual(['Goodbye'])
    expect(await titles(search(undefined))).toHaveLength(5)
  })
})
