import { join } from 'node:path'
import { Blueprint, LogicError, Migrator, QueryError } from '@orieljs/database'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { compileOnly, describeEachDriver, isolatedConfig } from './support/drivers'
import { useDatabase, type TestDatabase } from './support/models'

const fixtures = join(import.meta.dirname, 'fixtures/app/database')
const migrations = join(fixtures, 'rebuild-migrations')
const more = join(fixtures, 'rebuild-more-migrations')
const failing = join(fixtures, 'rebuild-failing-migrations')
const cascade = join(fixtures, 'rebuild-cascade-migrations')
const TABLES = ['rebuild_orphans', 'rebuild_posts', 'rebuild_users', 'rebuild_teams', 'rebuild_items', 'rebuild_owners', 'rebuild_pairs', 'rebuild_migrations']

async function dropTables(t: TestDatabase): Promise<void> {
  await t.schema.withoutForeignKeyConstraints(async () => {
    for (const table of TABLES) await t.schema.dropIfExists(table)
  })
}

describeEachDriver('changing keys on an existing table', (driver, config) => {
  let t: TestDatabase
  let migrator: Migrator

  beforeAll(async () => {
    t = useDatabase(driver, await isolatedConfig(driver, config(), 'oriel_rebuild_test'), { migrations: { table: 'rebuild_migrations' } })
  })
  afterAll(async () => {
    await dropTables(t)
    await t.close()
  })
  beforeEach(async () => {
    await dropTables(t)
    migrator = new Migrator(t.db, () => undefined)
  })

  test("a foreign key added in up() is enforced, and down()'s dropForeign and dropConstrainedForeignId roll back", async () => {
    await migrator.run([migrations])
    await t.db.table('rebuild_teams').insert({ name: 'Core' })
    await t.db.table('rebuild_users').insert([{ name: 'Ada', email: 'ada@example.com' }, { name: 'Lin', email: 'lin@example.com' }])
    await t.db.table('rebuild_posts').insert([{ user_id: 1, title: 'One' }, { user_id: 2, title: 'Two' }, { user_id: 2, title: 'Three' }])

    await migrator.run([migrations, more])
    expect(await t.db.table('rebuild_posts').count()).toBe(3)
    expect(await t.db.table('rebuild_users').count()).toBe(2)
    await expect(t.db.table('rebuild_users').insert({ team_id: 999, name: 'Bad', email: 'bad@example.com' })).rejects.toThrow(QueryError)
    await t.db.table('rebuild_users').insert({ team_id: 1, name: 'Kim', email: 'kim@example.com' })
    expect((await t.schema.getForeignKeys('rebuild_users')).map((key) => key.columns)).toEqual([['team_id']])
    expect((await t.schema.getForeignKeys('rebuild_posts')).map((key) => key.columns).sort()).toEqual([['editor_id'], ['user_id']])

    expect(await migrator.rollback([migrations, more])).toEqual([
      '2026_04_05_000000_add_editor_id_to_rebuild_posts_table',
      '2026_04_04_000000_add_team_foreign_to_rebuild_users_table',
    ])
    expect(await t.schema.hasColumn('rebuild_posts', 'editor_id')).toBe(false)
    expect(await t.schema.getForeignKeys('rebuild_users')).toEqual([])
    expect((await t.schema.getForeignKeys('rebuild_posts')).map((key) => key.columns)).toEqual([['user_id']])
    expect(await t.db.table('rebuild_posts').count()).toBe(3)
    await t.db.table('rebuild_users').insert({ team_id: 999, name: 'Now fine', email: 'fine@example.com' })

    await t.db.table('rebuild_users').where('id', 2).delete()
    expect(await t.db.table('rebuild_posts').count()).toBe(1)
    await t.db.table('rebuild_users').where('id', '>', 2).delete()
    expect(await migrator.run([migrations, more])).toHaveLength(2)
  })

  test('primary() and dropPrimary() on an existing table', async () => {
    await t.schema.create('rebuild_pairs', (table) => {
      table.integer('a')
      table.integer('b')
      table.string('label').nullable()
    })
    await t.db.table('rebuild_pairs').insert({ a: 1, b: 1, label: 'kept' })
    await t.schema.table('rebuild_pairs', (table) => table.primary(['a', 'b']))
    expect((await t.schema.getIndexes('rebuild_pairs')).filter((index) => index.primary).map((index) => index.columns)).toEqual([['a', 'b']])
    await expect(t.db.table('rebuild_pairs').insert({ a: 1, b: 1 })).rejects.toThrow(QueryError)
    await t.schema.table('rebuild_pairs', (table) => table.dropPrimary())
    expect((await t.schema.getIndexes('rebuild_pairs')).filter((index) => index.primary)).toEqual([])
    await t.db.table('rebuild_pairs').insert({ a: 1, b: 1 })
    expect(await t.db.table('rebuild_pairs').where('label', 'kept').count()).toBe(1)
  })
})

describe('the SQLite table rebuild', () => {
  let t: TestDatabase

  beforeAll(() => {
    t = useDatabase('sqlite', { driver: 'sqlite', database: ':memory:' }, { migrations: { table: 'rebuild_migrations' } })
  })
  afterAll(() => t.close())
  beforeEach(async () => {
    await dropTables(t)
    await t.schema.create('rebuild_owners', (table) => {
      table.id()
      table.string('name')
    })
    await t.schema.create('rebuild_items', (table) => {
      table.id()
      table.string('name').index()
      table.string('code').unique()
      table.enum('status', ['draft', 'live']).default('draft')
      table.unsignedBigInteger('owner_id').nullable()
    })
    await t.db.table('rebuild_owners').insert({ name: 'Owner' })
    for (const row of [{ name: 'A', code: 'a' }, { name: 'B', code: 'b', status: 'live' }, { name: 'C', code: 'c' }]) await t.db.table('rebuild_items').insert(row)
    await t.db.table('rebuild_items').where('id', 3).delete()
  })

  const items = () => t.db.table<{ id: number; name: string; status: string; owner_id: number | null }>('rebuild_items')

  test('keeps the rows, the indexes, the auto-increment sequence, a check constraint and a default', async () => {
    await t.schema.table('rebuild_items', (table) => void table.foreign('owner_id').references('id').on('rebuild_owners').cascadeOnDelete())

    expect((await items().orderBy('id').get()).all().map((row) => [row.id, row.name, row.status])).toEqual([[1, 'A', 'draft'], [2, 'B', 'live']])
    expect(await t.schema.hasIndex('rebuild_items', 'rebuild_items_name_index')).toBe(true)
    expect(await t.schema.hasIndex('rebuild_items', 'rebuild_items_code_unique', 'unique')).toBe(true)
    expect(await t.schema.hasIndex('rebuild_items', ['id'], 'primary')).toBe(true)
    expect(await t.db.table('rebuild_items').insertGetId({ name: 'D', code: 'd' })).toBe(4)
    expect((await items().where('name', 'D').first())?.status).toBe('draft')
    await expect(t.db.table('rebuild_items').insert({ name: 'E', code: 'e', status: 'bogus' })).rejects.toThrow(QueryError)
    await expect(t.db.table('rebuild_items').insert({ name: 'F', code: 'a' })).rejects.toThrow(QueryError)
    await expect(t.db.table('rebuild_items').insert({ name: 'G', code: 'g', owner_id: 999 })).rejects.toThrow(QueryError)
    expect(await t.schema.getForeignKeys('rebuild_items')).toEqual([
      { name: null, columns: ['owner_id'], foreign_schema: 'main', foreign_table: 'rebuild_owners', foreign_columns: ['id'], on_update: 'no action', on_delete: 'cascade' },
    ])

    await t.schema.table('rebuild_items', (table) => table.dropForeign(['owner_id']))
    expect(await t.schema.getForeignKeys('rebuild_items')).toEqual([])
    await t.db.table('rebuild_items').insert({ name: 'G', code: 'g', owner_id: 999 })
    expect(await t.db.table('rebuild_items').insertGetId({ name: 'H', code: 'h' })).toBe(6)
  })

  test('rebuilding a parent table keeps the rows of tables that cascade from it', async () => {
    await t.schema.create('rebuild_posts', (table) => {
      table.id()
      table.foreignId('user_id').constrained('rebuild_owners').cascadeOnDelete()
    })
    await t.db.table('rebuild_posts').insert([{ user_id: 1 }, { user_id: 1 }])
    await expect(t.schema.table('rebuild_owners', (table) => table.primary(['name']))).rejects.toThrow(
      new LogicError('[rebuild_owners] already has an auto-increment primary key [id]: drop it first with dropPrimary().'),
    )
    await t.schema.table('rebuild_owners', (table) => {
      table.dropPrimary()
      table.primary(['id'])
    })
    expect(await t.db.table('rebuild_posts').count()).toBe(2)
    expect((await t.db.select<{ foreign_keys: number }>('PRAGMA foreign_keys'))[0]!.foreign_keys).toBe(1)
  })

  test('a key change that breaks the tables referencing the rebuilt table throws and changes nothing', async () => {
    await t.schema.create('rebuild_posts', (table) => {
      table.id()
      table.foreignId('user_id').constrained('rebuild_owners')
    })
    await t.db.table('rebuild_posts').insert({ user_id: 1 })
    await expect(t.schema.table('rebuild_owners', (table) => table.dropPrimary())).rejects.toThrow(
      'foreign key mismatch - "rebuild_posts" referencing "rebuild_owners"',
    )
    expect(await t.schema.hasIndex('rebuild_owners', ['id'], 'primary')).toBe(true)
    expect(await t.schema.hasTable('__temp__rebuild_owners')).toBe(false)
    await t.db.table('rebuild_posts').insert({ user_id: 1 })
    expect(await t.db.table('rebuild_posts').count()).toBe(2)
    expect((await t.db.select<{ foreign_keys: number }>('PRAGMA foreign_keys'))[0]!.foreign_keys).toBe(1)
  })

  test('a new foreign key that existing rows break throws and leaves the table as it was', async () => {
    await t.db.table('rebuild_items').where('id', 1).update({ owner_id: 999 })
    await expect(t.schema.table('rebuild_items', (table) => void table.foreign('owner_id').references('id').on('rebuild_owners')))
      .rejects.toThrow('[rebuild_items] row 1 points at no row of [rebuild_owners]')
    expect(await t.schema.getForeignKeys('rebuild_items')).toEqual([])
    expect(await items().count()).toBe(2)
    expect(await t.schema.hasTable('__temp__rebuild_items')).toBe(false)
  })

  test('inside a transaction with foreign keys on, a table other tables reference is refused, others rebuild', async () => {
    await t.schema.create('rebuild_posts', (table) => {
      table.id()
      table.foreignId('user_id').constrained('rebuild_owners').cascadeOnDelete()
      table.unsignedBigInteger('item_id').nullable()
    })
    await t.db.table('rebuild_posts').insert({ user_id: 1 })
    await expect(t.db.transaction(() => t.schema.table('rebuild_owners', (table) => table.dropPrimary()))).rejects.toThrow(
      "SQLite can't rebuild [rebuild_owners] inside a transaction while foreign keys are on: [rebuild_posts] references it",
    )
    expect(await t.db.table('rebuild_posts').count()).toBe(1)
    await t.db.transaction(() => t.schema.table('rebuild_posts', (table) => void table.foreign('item_id').references('id').on('rebuild_items')))
    expect((await t.schema.getForeignKeys('rebuild_posts')).map((key) => key.columns).sort()).toEqual([['item_id'], ['user_id']])
    expect(await t.db.table('rebuild_posts').count()).toBe(1)
  })

  test('dropping a foreign key by name is refused, as in Laravel', async () => {
    await expect(t.schema.table('rebuild_items', (table) => table.dropForeign('rebuild_items_owner_id_foreign'))).rejects.toThrow(
      'This database driver does not support dropping foreign keys by name.',
    )
  })

  test("a migration that leaves rows breaking a foreign key fails, and SQLite's foreign keys are back on", async () => {
    const migrator = new Migrator(t.db, () => undefined)
    await migrator.run([migrations])
    await expect(migrator.run([migrations, failing])).rejects.toThrow(
      "Foreign key check failed: [rebuild_orphans] row 1 points at no row of [rebuild_users]. SQLite runs a migration with foreign keys off, so ON DELETE and ON UPDATE actions don't run in it: change the child rows first, or set withinTransaction = false.",
    )
    expect(await t.schema.hasTable('rebuild_orphans')).toBe(false)
    expect((await t.db.select<{ foreign_keys: number }>('PRAGMA foreign_keys'))[0]!.foreign_keys).toBe(1)
  })

  test('a migration outside a transaction runs with foreign keys on, so ON DELETE actions run', async () => {
    const migrator = new Migrator(t.db, () => undefined)
    await migrator.run([migrations])
    await t.db.table('rebuild_users').insert([{ name: 'Ada', email: 'ada@example.com' }, { name: 'Lin', email: 'lin@example.com' }])
    await t.db.table('rebuild_posts').insert([{ user_id: 1, title: 'One' }, { user_id: 2, title: 'Two' }])
    expect(await migrator.run([migrations, cascade])).toEqual(['2026_04_07_000000_delete_first_rebuild_user'])
    expect((await t.db.table<{ user_id: number }>('rebuild_posts').get()).all().map((post) => post.user_id)).toEqual([2])
    expect(await t.db.table('rebuild_migrations').where('migration', '2026_04_07_000000_delete_first_rebuild_user').count()).toBe(1)
  })

  test('a rebuild keeps an expression default', async () => {
    await t.db.statement(
      `create table "rebuild_pairs" ("id" integer primary key autoincrement not null, "owner_id" integer, "created" text not null default (datetime('now')))`,
    )
    await t.db.table('rebuild_pairs').insert({ owner_id: 1 })
    await t.schema.table('rebuild_pairs', (table) => void table.foreign('owner_id').references('id').on('rebuild_owners'))
    expect((await t.schema.getForeignKeys('rebuild_pairs')).map((key) => key.columns)).toEqual([['owner_id']])
    await t.db.table('rebuild_pairs').insert({ owner_id: 1 })
    const rows = (await t.db.table<{ id: number; created: string | null }>('rebuild_pairs').orderBy('id').get()).all()
    expect(rows).toHaveLength(2)
    for (const row of rows) expect(row.created).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/)
  })

  test('grammar.compile() of a blueprint that rebuilds the table points at Schema.table()', () => {
    const blueprint = new Blueprint('rebuild_items')
    blueprint.dropForeign(['owner_id'])
    expect(() => compileOnly('sqlite').getSchemaBuilder().grammar.compile(blueprint)).toThrow(
      'On SQLite, changing [rebuild_items] rebuilds the table from its live definition: run the blueprint with Schema.table().',
    )
  })
})
