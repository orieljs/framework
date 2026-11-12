import { LogicError, raw } from '@orieljs/database'
import { describe, expect, test } from 'vitest'
import { compileOnly } from './support/drivers'

const sqlite = compileOnly('sqlite')
const pg = compileOnly('pgsql')
const mysql = compileOnly('mysql')

describe('identifiers and placeholders per dialect', () => {
  test('columns, tables and aliases are quoted; values are bound', () => {
    const build = (c: typeof sqlite) => c.table('users as u').select('u.id', 'u.name as n', 'posts.*').where('u.votes', '>', 100)
    expect(build(sqlite).toSql()).toBe('select "u"."id", "u"."name" as "n", "posts".* from "users" as "u" where "u"."votes" > ?')
    expect(build(pg).toSql()).toBe('select "u"."id", "u"."name" as "n", "posts".* from "users" as "u" where "u"."votes" > $1')
    expect(build(mysql).toSql()).toBe('select `u`.`id`, `u`.`name` as `n`, `posts`.* from `users` as `u` where `u`.`votes` > ?')
    expect(build(pg).getBindings()).toEqual([100])
  })

  test('a hostile column name stays an identifier', () => {
    expect(sqlite.table('users').where('name" = 1 --', 'x').toSql()).toBe('select * from "users" where "name"" = 1 --" = ?')
  })

  test('identifier segments keep their whitespace (a padded key never names another column)', () => {
    expect(sqlite.table('users').where(' is_admin', 1).toSql()).toBe('select * from "users" where " is_admin" = ?')
    expect(sqlite.table('users').select('u.name  as  n', 'u. id').toSql()).toBe('select "u"."name" as "n", "u"." id" from "users"')
    expect(mysql.table('users').where('is_admin ', 1).toSql()).toBe('select * from `users` where `is_admin ` = ?')
  })

  test('operators are whitelisted and order directions validated', () => {
    expect(() => sqlite.table('users').where('id', '; drop table users', 1)).toThrow('Illegal operator [; drop table users].')
    expect(() => sqlite.table('users').orderBy('id', 'sideways' as never)).toThrow('Order direction must be "asc" or "desc".')
  })

  test('ilike is Postgres-only; elsewhere it becomes like', () => {
    expect(pg.table('users').where('name', 'ilike', '%a%').toSql()).toBe('select * from "users" where "name"::text ilike $1')
    expect(sqlite.table('users').where('name', 'ilike', '%a%').toSql()).toBe('select * from "users" where "name" like ?')
  })
})

describe('where clauses', () => {
  test('nested groups, or, not, null, in, between, column, raw and exists', () => {
    const sql = sqlite
      .table('users')
      .where('active', true)
      .where((q) => q.where('votes', '>', 10).orWhere('name', 'Taylor'))
      .whereNot((q) => q.where('banned', 1))
      .whereNull('deleted_at')
      .orWhereNotNull('verified_at')
      .whereIn('id', [1, 2])
      .whereNotIn('id', [])
      .whereIn('role', [])
      .whereBetween('votes', [1, 5])
      .whereColumn('updated_at', '>', 'created_at')
      .whereRaw('lower(email) = ?', ['a@b.c'])
      .whereExists((q) => q.from('posts').whereColumn('posts.user_id', 'users.id'))
      .toSql()
    expect(sql).toBe(
      'select * from "users" where "active" = ? and ("votes" > ? or "name" = ?) and not ("banned" = ?) and "deleted_at" is null ' +
        'or "verified_at" is not null and "id" in (?, ?) and 1 = 1 and 0 = 1 and "votes" between ? and ? ' +
        'and "updated_at" > "created_at" and lower(email) = ? and exists (select * from "posts" where "posts"."user_id" = "users"."id")',
    )
  })

  test('array conditions, null values and the in operator', () => {
    expect(sqlite.table('users').where({ name: 'a', votes: 2 }).toSql()).toBe('select * from "users" where ("name" = ? and "votes" = ?)')
    expect(sqlite.table('users').where('deleted_at', null).where('email', '!=', null).toSql()).toBe(
      'select * from "users" where "deleted_at" is null and "email" is not null',
    )
    expect(sqlite.table('users').where('id', 'in', [1, 2]).toSql()).toBe('select * from "users" where "id" in (?, ?)')
  })

  test('subqueries in whereIn and whereSub', () => {
    const ids = sqlite.table('posts').select('user_id')
    expect(sqlite.table('users').whereIn('id', ids).toSql()).toBe('select * from "users" where "id" in (select "user_id" from "posts")')
    const count = sqlite.table('posts').selectRaw('count(*)').whereColumn('posts.user_id', 'users.id')
    expect(sqlite.table('users').whereSub(count, '>=', 3).toSql()).toBe(
      'select * from "users" where (select count(*) from "posts" where "posts"."user_id" = "users"."id") >= ?',
    )
  })
})

describe('select components', () => {
  test('joins, grouping, having, ordering, limit, offset and locks', () => {
    const build = (c: typeof sqlite) =>
      c
        .table('users')
        .select('users.id')
        .selectRaw('count(posts.id) as posts_count')
        .join('posts', 'posts.user_id', '=', 'users.id')
        .leftJoin('teams', (j) => j.on('teams.id', '=', 'users.team_id').where('teams.active', 1))
        .groupBy('users.id')
        .having('posts_count', '>', 2)
        .orderBy('users.id', 'desc')
        .forPage(3, 10)
        .lockForUpdate()
    const tail = 'group by "users"."id" having "posts_count" > ? order by "users"."id" desc limit 10 offset 20'
    expect(build(sqlite).toSql()).toBe(
      'select "users"."id", count(posts.id) as posts_count from "users" inner join "posts" on "posts"."user_id" = "users"."id" ' +
        'left join "teams" on "teams"."id" = "users"."team_id" and "teams"."active" = ? ' + tail,
    )
    expect(build(pg).toSql()).toMatch(/limit 10 offset 20 for update$/)
    expect(build(mysql).sharedLock().toSql()).toMatch(/limit 10 offset 20 lock in share mode$/)
    expect(build(pg).sharedLock().toSql()).toMatch(/for share$/)
  })

  test('offset without a limit gets the dialect-specific limit', () => {
    expect(sqlite.table('users').offset(5).toSql()).toBe('select * from "users" limit -1 offset 5')
    expect(mysql.table('users').offset(5).toSql()).toBe('select * from `users` limit 18446744073709551615 offset 5')
    expect(pg.table('users').offset(5).toSql()).toBe('select * from "users" offset 5')
  })

  test('latest, oldest, inRandomOrder, reorder and raw expressions', () => {
    expect(sqlite.table('posts').latest().oldest('id').toSql()).toBe('select * from "posts" order by "created_at" desc, "id" asc')
    expect(mysql.table('posts').inRandomOrder().toSql()).toBe('select * from `posts` order by RAND()')
    expect(pg.table('posts').latest().reorder('title').toSql()).toBe('select * from "posts" order by "title" asc')
    expect(sqlite.table('posts').select(raw('count(*) as c')).toSql()).toBe('select count(*) as c from "posts"')
  })
})

describe('insert, upsert, update and delete statements', () => {
  test('multi-row inserts use the union of the rows\' keys', () => {
    const compiled = sqlite.compile(sqlite.table('users').grammar.compileInsert(sqlite.table('users'), [{ a: 1 }, { b: 2 }]))
    expect(compiled.sql).toBe('insert into "users" ("a", "b") values (?, ?), (?, ?)')
    expect(compiled.parameters).toEqual([1, null, null, 2])
  })

  test('upsert syntax per dialect', () => {
    const upsert = (c: typeof sqlite) => {
      const query = c.table('users')
      return c.compile(query.grammar.compileUpsert(query, [{ email: 'a', name: 'b' }], ['email'], ['name'])).sql
    }
    expect(upsert(sqlite)).toBe('insert into "users" ("email", "name") values (?, ?) on conflict ("email") do update set "name" = "excluded"."name"')
    expect(upsert(pg)).toBe('insert into "users" ("email", "name") values ($1, $2) on conflict ("email") do update set "name" = "excluded"."name"')
    expect(upsert(mysql)).toBe(
      'insert into `users` (`email`, `name`) values (?, ?) as `laravel_upsert_alias` on duplicate key update `name` = `laravel_upsert_alias`.`name`',
    )
  })

  test('update and delete refuse limits they would silently ignore', async () => {
    await expect(pg.table('users').limit(1).delete()).rejects.toThrow("delete() with joins, offset or (except on MySQL) limit isn't supported")
    await expect(sqlite.table('users').join('posts', 'a', '=', 'b').update({ a: 1 })).rejects.toThrow('update() with joins')
  })
})

describe('aggregates over a distinct or grouped query', () => {
  test('sum/avg target the real column, not the literal *', () => {
    const grouped = sqlite.table('orders').groupBy('user_id')
    expect(sqlite.compile(grouped.grammar.compileAggregate(grouped, 'sum', 'amount')).sql).toBe(
      'select sum("amount") as "aggregate" from (select "amount" from "orders" group by "user_id") as "temp_table"',
    )
    const distinct = sqlite.table('orders').distinct()
    expect(sqlite.compile(distinct.grammar.compileAggregate(distinct, 'avg', 'votes')).sql).toBe(
      'select avg("votes") as "aggregate" from (select distinct "votes" from "orders") as "temp_table"',
    )
    expect(sqlite.compile(grouped.grammar.compileAggregate(grouped, 'count', '*')).sql).toBe(
      'select count(*) as "aggregate" from (select * from "orders" group by "user_id") as "temp_table"',
    )
  })

  test('a raw expression cannot be aggregated this way, except with count', () => {
    const grouped = sqlite.table('orders').groupBy('user_id')
    expect(() => grouped.grammar.compileAggregate(grouped, 'sum', raw('amount * 2'))).toThrow(LogicError)
  })
})
