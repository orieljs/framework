import { Container } from '@orieljs/container'
import { Connection, QueryError, Schema, SchemaBuilderToken, type SchemaBuilder } from '@orieljs/database'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { describeEachDriver, isolatedConfig } from './support/drivers'

describeEachDriver('schema builder', (driver, config) => {
  let db: Connection
  let schema: SchemaBuilder

  beforeAll(async () => {
    db = new Connection(driver, await isolatedConfig(driver, config(), 'oriel_schema_test'))
    schema = db.getSchemaBuilder()
  })
  afterAll(() => db.disconnect())
  beforeEach(async () => {
    for (const table of ['sch_posts', 'sch_members', 'sch_users', 'sch_renamed']) await schema.dropIfExists(table)
  })

  const createUsers = () =>
    schema.create('sch_users', (t) => {
      t.id()
      t.string('name')
      t.string('email').unique()
      t.boolean('active').default(true)
      t.text('bio').nullable()
      t.timestamps()
    })

  const createPosts = () =>
    schema.create('sch_posts', (t) => {
      t.id()
      t.foreignId('user_id').constrained('sch_users').cascadeOnDelete()
      t.string('title')
    })

  test('create, hasTable, hasColumn and getColumns', async () => {
    await createUsers()
    expect(await schema.hasTable('sch_users')).toBe(true)
    expect(await schema.hasTable('sch_missing')).toBe(false)
    expect(await schema.hasColumn('sch_users', 'EMAIL')).toBe(true)
    expect(await schema.hasColumns('sch_users', ['name', 'nope'])).toBe(false)
    expect(await schema.getColumnListing('sch_users')).toEqual(['id', 'name', 'email', 'active', 'bio', 'created_at', 'updated_at'])

    const columns = Object.fromEntries((await schema.getColumns('sch_users')).map((column) => [column.name, column]))
    expect(columns.id).toMatchObject({ auto_increment: true, nullable: false })
    expect(columns.name).toMatchObject({ auto_increment: false, nullable: false })
    expect(columns.bio!.nullable).toBe(true)
    const typeNames = { sqlite: ['integer', 'tinyint', 'datetime'], pgsql: ['int8', 'bool', 'timestamp'], mysql: ['bigint', 'tinyint', 'timestamp'] }[driver]
    expect([columns.id!.type_name, columns.active!.type_name, columns.created_at!.type_name]).toEqual(typeNames)
  })

  test('defaults, unique indexes and cascading foreign keys are enforced', async () => {
    await createUsers()
    await createPosts()
    await db.table('sch_users').insert({ name: 'Taylor', email: 'taylor@example.com' })
    const user = await db.table<{ id: number; active: unknown }>('sch_users').first()
    expect(Boolean(user!.active)).toBe(true)
    await expect(db.table('sch_users').insert({ name: 'Copy', email: 'taylor@example.com' })).rejects.toThrow(QueryError)
    await db.table('sch_posts').insert({ user_id: user!.id, title: 'Hello' })
    await expect(db.table('sch_posts').insert({ user_id: 999, title: 'Orphan' })).rejects.toThrow(QueryError)
    await db.table('sch_users').delete()
    expect(await db.table('sch_posts').count()).toBe(0)
  })

  test('table() adds, indexes, renames and drops columns', async () => {
    await createUsers()
    await schema.table('sch_users', (t) => {
      t.string('nickname').nullable()
      t.index('name')
      t.renameColumn('bio', 'about')
    })
    await schema.table('sch_users', (t) => t.dropColumn('about'))
    expect(await schema.getColumnListing('sch_users')).toEqual(['id', 'name', 'email', 'active', 'created_at', 'updated_at', 'nickname'])
    await schema.table('sch_users', (t) => t.dropIndex(['name']))
  })

  test('rename, drop and dropIfExists', async () => {
    await createUsers()
    await schema.rename('sch_users', 'sch_renamed')
    expect(await schema.hasTable('sch_renamed')).toBe(true)
    await schema.drop('sch_renamed')
    await expect(schema.drop('sch_renamed')).rejects.toThrow(QueryError)
    await expect(schema.dropIfExists('sch_renamed')).resolves.toBeUndefined()
  })

  test.skipIf(driver === 'pgsql')('withoutForeignKeyConstraints() runs its callback with checks off', async () => {
    await createUsers()
    await createPosts()
    await schema.withoutForeignKeyConstraints(async () => {
      await db.table('sch_posts').insert({ user_id: 999, title: 'Allowed' })
    })
    expect(await db.table('sch_posts').count()).toBe(1)
    await expect(db.table('sch_posts').insert({ user_id: 998, title: 'Checked again' })).rejects.toThrow(QueryError)
  })

  test.skipIf(driver === 'mysql')('dropAllTables() drops every table, foreign keys included', async () => {
    await createUsers()
    await createPosts()
    await schema.dropAllTables()
    expect(await schema.getTables()).toEqual([])
  })

  test('the Schema facade resolves the bound SchemaBuilder', async () => {
    const app = new Container()
    app.bind(SchemaBuilderToken, () => db.getSchemaBuilder())
    await app.run(async () => {
      await Schema.create('sch_members', (t) => {
        t.id()
        t.string('name')
      })
      expect(await Schema.hasTable('sch_members')).toBe(true)
    })
  })
})
