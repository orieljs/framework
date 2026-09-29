import { join } from 'node:path'
import { Container } from '@orieljs/container'
import { DatabaseManager } from '@orieljs/contracts'
import { DatabaseManagerImpl, Migrator, SchemaBuilderToken, type DatabaseConfig } from '@orieljs/database'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { describeEachDriver, isolatedConfig } from './support/drivers'
import { useDatabase, type TestDatabase } from './support/models'

const migrations = join(import.meta.dirname, 'fixtures/app/database/migrations')
const more = join(import.meta.dirname, 'fixtures/app/database/more-migrations')
const failing = join(import.meta.dirname, 'fixtures/app/database/failing-migrations')

describeEachDriver('migrator', (driver, config) => {
  let t: TestDatabase
  let output: string[]
  let migrator: Migrator

  beforeAll(async () => {
    t = useDatabase(driver, await isolatedConfig(driver, config(), 'oriel_migrator_test'), { migrations: { table: 'mig_migrations' } })
  })
  afterAll(async () => {
    for (const table of ['mig_posts', 'mig_tags', 'mig_broken', 'mig_users', 'mig_migrations']) await t.schema.dropIfExists(table)
    await t.close()
  })
  beforeEach(async () => {
    for (const table of ['mig_posts', 'mig_tags', 'mig_broken', 'mig_users', 'mig_migrations']) await t.schema.dropIfExists(table)
    output = []
    migrator = new Migrator(t.db, (line) => output.push(line))
  })

  test('run() creates the repository, runs pending migrations in name order and records one batch', async () => {
    expect(await migrator.run([migrations])).toEqual([
      '2026_01_01_000000_create_mig_users_table',
      '2026_01_02_000000_create_mig_posts_table',
      '2026_01_03_000000_add_votes_to_mig_users_table',
    ])
    expect(output[0]).toBe('Running migrations.')
    expect(output[1]).toBe('  2026_01_01_000000_create_mig_users_table DONE')
    expect(await t.schema.hasColumn('mig_users', 'votes')).toBe(true)
    expect((await t.db.table('mig_migrations').pluck('batch')).all()).toEqual([1, 1, 1])
    expect(await migrator.run([migrations])).toEqual([])
    expect(output.at(-1)).toBe('Nothing to migrate.')
  })

  test('each run is a new batch; rollback() undoes the last batch only', async () => {
    await migrator.run([migrations])
    await migrator.run([migrations, more])
    expect(await t.schema.hasTable('mig_tags')).toBe(true)
    expect(await migrator.rollback([migrations, more])).toEqual(['2026_02_01_000000_create_mig_tags_table'])
    expect(await t.schema.hasTable('mig_tags')).toBe(false)
    expect(await t.schema.hasTable('mig_users')).toBe(true)
    expect(await migrator.rollback([migrations, more], { step: 1 })).toEqual(['2026_01_03_000000_add_votes_to_mig_users_table'])
    expect(await t.schema.hasColumn('mig_users', 'votes')).toBe(false)
  })

  test('step runs each migration in its own batch; status() lists ran and pending migrations', async () => {
    await migrator.run([migrations], { step: true })
    expect((await t.db.table('mig_migrations').orderBy('id').pluck('batch')).all()).toEqual([1, 2, 3])
    expect(await migrator.status([migrations, more])).toEqual([
      { name: '2026_01_01_000000_create_mig_users_table', ran: true, batch: 1 },
      { name: '2026_01_02_000000_create_mig_posts_table', ran: true, batch: 2 },
      { name: '2026_01_03_000000_add_votes_to_mig_users_table', ran: true, batch: 3 },
      { name: '2026_02_01_000000_create_mig_tags_table', ran: false, batch: undefined },
    ])
  })

  test('reset() rolls everything back, newest first', async () => {
    await migrator.run([migrations])
    expect(await migrator.reset([migrations])).toEqual([
      '2026_01_03_000000_add_votes_to_mig_users_table',
      '2026_01_02_000000_create_mig_posts_table',
      '2026_01_01_000000_create_mig_users_table',
    ])
    expect(await t.schema.hasTable('mig_users')).toBe(false)
    expect(await t.db.table('mig_migrations').count()).toBe(0)
  })

  test.skipIf(driver === 'mysql')('fresh() drops every table and migrates again', async () => {
    await migrator.run([migrations])
    await t.db.table('mig_users').insert({ name: 'x', email: 'x@example.com' })
    await migrator.fresh([migrations])
    expect(await t.db.table('mig_users').count()).toBe(0)
    expect((await t.db.table('mig_migrations').pluck('batch')).all()).toEqual([1, 1, 1])
  })

  test.skipIf(driver === 'mysql')('a failing migration rolls back its own DDL where DDL is transactional', async () => {
    await expect(migrator.run([failing])).rejects.toThrow('half done')
    expect(await t.schema.hasTable('mig_broken')).toBe(false)
    expect(await t.db.table('mig_migrations').count()).toBe(0)
  })
})

describe('migrator and the default connection', () => {
  test('running migrations leaves the default connection following config', async () => {
    const settings: DatabaseConfig = {
      default: 'main',
      connections: { main: { driver: 'sqlite', database: ':memory:' }, other: { driver: 'sqlite', database: ':memory:' } },
    }
    const manager = new DatabaseManagerImpl(() => settings)
    const previous = Container.getInstance()
    const app = new Container()
    app.instance(DatabaseManager, manager)
    app.bind(SchemaBuilderToken, () => manager.getSchemaBuilder())
    Container.setInstance(app)
    try {
      await new Migrator(manager, () => undefined).run([migrations])
      await new Migrator(manager, () => undefined).setConnection('other').run([migrations])
      expect(await manager.connection('other').getSchemaBuilder().hasTable('mig_users')).toBe(true)
      settings.default = 'other'
      expect(manager.getDefaultConnection()).toBe('other')
      manager.setDefaultConnection('main')
      await new Migrator(manager, () => undefined).setConnection('other').reset([migrations])
      expect(manager.getDefaultConnection()).toBe('main')
    } finally {
      Container.setInstance(previous)
      await manager.disconnectAll()
    }
  })
})
