import { Connection, type SchemaBuilder } from '@orieljs/database'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { describeEachDriver, isolatedConfig } from './support/drivers'

const TABLES = ['introspect_post_tag', 'introspect_posts', 'introspect_tags', 'introspect_users']

describeEachDriver('schema introspection', (driver, config) => {
  let db: Connection
  let schema: SchemaBuilder

  beforeAll(async () => {
    db = new Connection(driver, await isolatedConfig(driver, config(), 'oriel_introspect_test'))
    schema = db.getSchemaBuilder()
  })
  afterAll(async () => {
    for (const table of TABLES) await schema.dropIfExists(table)
    await db.disconnect()
  })
  beforeEach(async () => {
    for (const table of TABLES) await schema.dropIfExists(table)
    await schema.create('introspect_users', (t) => {
      t.id()
      t.string('name').index()
      t.string('email').unique()
      t.string('team')
      t.index(['team', 'name'], 'introspect_users_team_name')
    })
    await schema.create('introspect_tags', (t) => {
      t.id()
      t.string('label')
    })
    await schema.create('introspect_posts', (t) => {
      t.id()
      t.foreignId('user_id').constrained('introspect_users').cascadeOnDelete()
      t.unsignedBigInteger('editor_id').nullable()
      t.foreign('editor_id').references('id').on('introspect_users').nullOnDelete().cascadeOnUpdate()
      t.string('title')
    })
    await schema.create('introspect_post_tag', (t) => {
      t.unsignedBigInteger('post_id')
      t.unsignedBigInteger('tag_id')
      t.primary(['post_id', 'tag_id'])
    })
  })

  test('getIndexes() lists the primary key, unique and plain indexes with their columns', async () => {
    const indexes = await schema.getIndexes('introspect_users')
    const byName = Object.fromEntries(indexes.map((index) => [index.name, index]))
    const primary = indexes.filter((index) => index.primary)
    expect(primary).toHaveLength(1)
    expect(primary[0]).toMatchObject({ columns: ['id'], unique: true, primary: true })
    expect(byName.introspect_users_email_unique).toMatchObject({ columns: ['email'], unique: true, primary: false })
    expect(byName.introspect_users_name_index).toMatchObject({ columns: ['name'], unique: false, primary: false })
    expect(byName.introspect_users_team_name).toMatchObject({ columns: ['team', 'name'], unique: false, primary: false })
    expect(indexes).toHaveLength(4)
    for (const index of indexes) expect(index.type === null || typeof index.type === 'string').toBe(true)
    if (driver === 'sqlite') expect(indexes.every((index) => index.type === null)).toBe(true)
    else expect(byName.introspect_users_name_index!.type).toBe('btree')
  })

  test('a composite primary key is one index with both columns', async () => {
    const primary = (await schema.getIndexes('introspect_post_tag')).filter((index) => index.primary)
    expect(primary).toHaveLength(1)
    expect(primary[0]!.columns).toEqual(['post_id', 'tag_id'])
  })

  test('getIndexListing() and hasIndex() by name, by columns and by type', async () => {
    expect(await schema.getIndexListing('introspect_users')).toEqual(
      expect.arrayContaining(['introspect_users_email_unique', 'introspect_users_name_index', 'introspect_users_team_name']),
    )
    expect(await schema.hasIndex('introspect_users', 'introspect_users_email_unique')).toBe(true)
    expect(await schema.hasIndex('introspect_users', 'introspect_users_email_unique', 'unique')).toBe(true)
    expect(await schema.hasIndex('introspect_users', 'introspect_users_name_index', 'unique')).toBe(false)
    expect(await schema.hasIndex('introspect_users', ['team', 'name'])).toBe(true)
    expect(await schema.hasIndex('introspect_users', ['name', 'team'])).toBe(false)
    expect(await schema.hasIndex('introspect_users', ['id'], 'primary')).toBe(true)
    expect(await schema.hasIndex('introspect_users', 'introspect_users_missing')).toBe(false)
  })

  test('getForeignKeys() lists each key with its columns, table and actions', async () => {
    const keys = await schema.getForeignKeys('introspect_posts')
    expect(keys).toHaveLength(2)
    const user = keys.find((key) => key.columns[0] === 'user_id')!
    const editor = keys.find((key) => key.columns[0] === 'editor_id')!
    expect(user).toMatchObject({
      columns: ['user_id'],
      foreign_table: 'introspect_users',
      foreign_columns: ['id'],
      on_delete: 'cascade',
      on_update: 'no action',
    })
    expect(editor).toMatchObject({ columns: ['editor_id'], foreign_columns: ['id'], on_delete: 'set null', on_update: 'cascade' })
    expect(typeof user.foreign_schema).toBe('string')
    expect(user.name).toBe(driver === 'sqlite' ? null : 'introspect_posts_user_id_foreign')
    expect(await schema.getForeignKeys('introspect_users')).toEqual([])
  })
})
