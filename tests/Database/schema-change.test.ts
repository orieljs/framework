import { Blueprint, Connection, LogicError, type ColumnInfo, type SchemaBuilder } from '@orieljs/database'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { compileOnly, describeEachDriver, isolatedConfig } from './support/drivers'

/** The DDL a blueprint for an existing table compiles to on one connection. */
function ddl(connection: Connection, table: string, callback: (t: Blueprint) => void): string[] {
  const blueprint = new Blueprint(table)
  callback(blueprint)
  return connection.getSchemaBuilder().grammar.compile(blueprint).map((statement) => connection.compile(statement).sql)
}

describe('change() compiles to Laravel 11+ statements', () => {
  test('Postgres: type, nullability and default per column, and the comment reset', () => {
    expect(ddl(compileOnly('pgsql'), 'users', (t) => void t.string('name', 500).nullable().change())).toEqual([
      'alter table "users" alter column "name" type varchar(500), alter column "name" drop not null, alter column "name" drop default',
      'comment on column "users"."name" is NULL',
    ])
    expect(ddl(compileOnly('pgsql'), 'users', (t) => void t.integer('votes').default(5).comment('Up votes').change())).toEqual([
      `alter table "users" alter column "votes" type integer, alter column "votes" set not null, alter column "votes" set default '5'`,
      `comment on column "users"."votes" is 'Up votes'`,
    ])
    expect(ddl(compileOnly('pgsql'), 'users', (t) => void t.bigIncrements('id').change())[0]).toBe(
      'alter table "users" alter column "id" type bigint, alter column "id" set not null',
    )
  })

  test('MySQL: modify with the full definition; an auto-increment column keeps its key', () => {
    expect(ddl(compileOnly('mysql'), 'users', (t) => void t.string('name', 500).nullable().change())).toEqual([
      'alter table `users` modify `name` varchar(500) null',
    ])
    expect(ddl(compileOnly('mysql'), 'users', (t) => void t.bigIncrements('id').change())).toEqual([
      'alter table `users` modify `id` bigint unsigned not null auto_increment',
    ])
  })

  test('a changed column is not added, and a fluent index on it is still created', () => {
    expect(ddl(compileOnly('mysql'), 'users', (t) => {
      t.string('nickname').nullable()
      t.string('email', 320).index().change()
    })).toEqual([
      'alter table `users` add `nickname` varchar(255) null',
      'alter table `users` modify `email` varchar(320) not null',
      'alter table `users` add index `users_email_index`(`email`)',
    ])
  })
})

describeEachDriver('change() on an existing column', (driver, config) => {
  let db: Connection
  let schema: SchemaBuilder
  const columns = async (): Promise<Record<string, ColumnInfo>> =>
    Object.fromEntries((await schema.getColumns('change_users')).map((column) => [column.name, column]))

  beforeAll(async () => {
    db = new Connection(driver, await isolatedConfig(driver, config(), 'oriel_change_test'))
    schema = db.getSchemaBuilder()
  })
  afterAll(async () => {
    await schema.dropIfExists('change_users')
    await db.disconnect()
  })
  beforeEach(async () => {
    await schema.dropIfExists('change_users')
    await schema.create('change_users', (t) => {
      t.id()
      t.string('name', 100).default('anon')
      t.string('email').unique()
      t.integer('votes').default(0)
      t.string('bio').nullable()
    })
    await db.table('change_users').insert([
      { name: 'Ada', email: 'ada@example.com', votes: 3, bio: 'First' },
      { name: 'Lin', email: 'lin@example.com', votes: 1, bio: 'Second' },
    ])
  })

  test('widens a string and makes it nullable; a modifier left out is dropped (the default)', async () => {
    await schema.table('change_users', (t) => void t.string('name', 500).nullable().change())
    const name = (await columns()).name!
    expect(name.nullable).toBe(true)
    expect(name.default).toBeNull()
    if (driver !== 'sqlite') expect(name.type).toMatch(/\(500\)/)
    await db.table('change_users').insert({ name: 'x'.repeat(300), email: 'long@example.com' })
    await db.table('change_users').insert({ name: null, email: 'none@example.com' })
    expect(await db.table('change_users').whereNull('name').count()).toBe(1)
  })

  test('changes a default and makes a nullable column required, keeping rows and other indexes', async () => {
    await schema.table('change_users', (t) => {
      t.integer('votes').default(5).change()
      t.string('bio', 500).default('').change()
    })
    const changed = await columns()
    expect(changed.votes!.default).toMatch(/5/)
    expect(changed.bio!.nullable).toBe(false)
    await db.table('change_users').insert({ name: 'Kim', email: 'kim@example.com' })
    expect((await db.table<{ votes: number }>('change_users').where('email', 'kim@example.com').first())!.votes).toBe(5)
    expect((await db.table('change_users').orderBy('id').pluck('bio')).all()).toEqual(['First', 'Second', ''])
    expect(await schema.hasIndex('change_users', ['email'], 'unique')).toBe(true)
  })

  test('a fluent index on a changed column is added', async () => {
    await schema.table('change_users', (t) => void t.string('name', 200).default('anon').index().change())
    expect(await schema.hasIndex('change_users', 'change_users_name_index')).toBe(true)
    expect((await columns()).name!.nullable).toBe(false)
  })

  test.runIf(driver === 'sqlite')('SQLite: changing a missing column throws', async () => {
    await expect(schema.table('change_users', (t) => void t.string('missing').change())).rejects.toThrow(
      new LogicError('[change_users] has no column [missing] to change.'),
    )
  })
})
