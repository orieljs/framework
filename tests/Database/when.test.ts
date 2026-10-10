import { type Builder, Model } from '@orieljs/database'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { compileOnly } from './support/drivers'
import { useDatabase, type TestDatabase } from './support/models'

const db = compileOnly('sqlite')
const users = () => db.table('users')

describe('when()', () => {
  test('runs the callback with the query and the value when the value is truthy', () => {
    const seen: unknown[] = []
    const sql = users()
      .when('taylor', (query, name) => {
        seen.push(name)
        query.where('name', name)
      })
      .toSql()
    expect(sql).toBe('select * from "users" where "name" = ?')
    expect(seen).toEqual(['taylor'])
  })

  test('skips the callback for a falsy value, and runs otherwise(query, value) instead when given', () => {
    for (const value of [false, 0, '', null, undefined]) {
      expect(users().when(value, (query) => query.where('a', 1)).toSql()).toBe('select * from "users"')
    }
    const seen: unknown[] = []
    const sql = users()
      .when(0, (query) => query.where('a', 1), (query, value) => {
        seen.push(value)
        query.where('b', 2)
      })
      .toSql()
    expect(sql).toBe('select * from "users" where "b" = ?')
    expect(seen).toEqual([0])
  })

  test("truthiness is JavaScript's: '0' and [] are truthy, so the callback runs (PHP would skip it)", () => {
    for (const value of ['0', []]) {
      const seen: unknown[] = []
      const sql = users()
        .when(value, (query, given) => {
          seen.push(given)
          query.where('active', 0)
        })
        .toSql()
      expect(sql).toBe('select * from "users" where "active" = ?')
      expect(seen).toEqual([value])
    }
  })

  test('a function value is called with the query first, and its result is the condition', () => {
    let received: unknown
    const sql = users()
      .where('active', true)
      .when((query) => {
        received = query
        return query.wheres.length
      }, (query, count) => query.where('count', count))
      .toSql()
    expect(sql).toBe('select * from "users" where "active" = ? and "count" = ?')
    expect(received).toBeDefined()
    expect(users().when(() => false, (query) => query.where('a', 1)).toSql()).toBe('select * from "users"')
  })

  test("returns the same query whatever the callback returns (Laravel's ?? $this, typed)", () => {
    const query = users()
    expect(query.when(true, () => 'ignored')).toBe(query)
    expect(query.when(false, () => 'ignored', () => 42)).toBe(query)
  })
})

describe('unless()', () => {
  test('runs the callback when the value is falsy, otherwise(query, value) when it is truthy', () => {
    expect(users().unless(false, (query) => query.where('a', 1)).toSql()).toBe('select * from "users" where "a" = ?')
    expect(users().unless('x', (query) => query.where('a', 1)).toSql()).toBe('select * from "users"')
    const seen: unknown[] = []
    const sql = users()
      .unless('admin', (query) => query.where('a', 1), (query, role) => {
        seen.push(role)
        query.where('role', role)
      })
      .toSql()
    expect(sql).toBe('select * from "users" where "role" = ?')
    expect(seen).toEqual(['admin'])
  })

  test('a function value is called with the query first', () => {
    expect(users().unless(() => 0, (query) => query.where('a', 1)).toSql()).toBe('select * from "users" where "a" = ?')
  })
})

class WhenPost extends Model {
  protected override table = 'when_posts'

  static scopePublished(query: Builder<WhenPost>) {
    return query.whereNotNull('published_at')
  }
}

class WhenUser extends Model {
  protected override table = 'when_users'

  posts() {
    return this.hasMany(WhenPost, 'user_id')
  }
}

describe('Model.when() and Model.unless()', () => {
  let t: TestDatabase
  beforeAll(() => {
    t = useDatabase('sqlite', { driver: 'sqlite', database: ':memory:' })
  })
  afterAll(async () => {
    await t.close()
  })

  test('start a query of the model, with its local scopes inside the callback', () => {
    expect(WhenPost.when(true, (query) => query.published()).toSql()).toBe('select * from "when_posts" where "published_at" is not null')
    expect(WhenPost.when('', (query) => query.published()).toSql()).toBe('select * from "when_posts"')
    expect(WhenPost.unless(false, (query) => query.published()).toSql()).toBe('select * from "when_posts" where "published_at" is not null')
    expect(WhenPost.unless(true, (query) => query.published(), (query) => query.where('id', 1)).toSql()).toBe('select * from "when_posts" where "id" = ?')
  })

  test('Eloquent queries and relations have them too', () => {
    expect(WhenPost.query().where('id', '>', 1).when(1, (query) => query.published()).toSql()).toBe(
      'select * from "when_posts" where "id" > ? and "published_at" is not null',
    )
    const user = new WhenUser().forceFill({ id: 7 })
    expect(user.posts().when(true, (query) => query.whereNotNull('published_at')).toSql()).toBe(
      'select * from "when_posts" where "when_posts"."user_id" = ? and "when_posts"."user_id" is not null and "published_at" is not null',
    )
  })
})
