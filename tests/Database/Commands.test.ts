import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { ClosureCommand, CommandContext, ConsoleKernel } from '@orieljs/contracts'
import { DatabaseManagerImpl, guessTable, registerMigrationCommands, runSeeder, type DatabaseCommandContext, type DatabaseConfig } from '@orieljs/database'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { useDatabase, type TestDatabase } from './support/models'

type Handler = (this: CommandContext, ...args: unknown[]) => number | void | Promise<number | void>

/** Records closure commands; run() calls one with a fake command object (options, arguments, output). */
class FakeKernel {
  readonly commands = new Map<string, Handler>()
  readonly descriptions = new Map<string, string>()
  output: string[] = []

  command(signature: string, handler: Handler): ClosureCommand {
    const name = signature.split(' ')[0]!
    this.commands.set(name, handler)
    const descriptions = this.descriptions
    return {
      signature,
      description: '',
      handle: () => undefined,
      purpose(description: string) {
        descriptions.set(name, description)
        return this
      },
    } as unknown as ClosureCommand
  }

  async run(name: string, options: Record<string, unknown> = {}, args: Record<string, unknown> = {}): Promise<number | void> {
    const handler = this.commands.get(name)
    if (!handler) throw new Error(`No command ${name}`)
    const command = {
      signature: name,
      description: '',
      handle: () => undefined,
      option: (key: string) => options[key],
      argument: (key: string) => args[key],
      info: (message: string) => this.output.push(`INFO ${message}`),
      line: (message: string) => this.output.push(message),
      error: (message: string) => this.output.push(`ERROR ${message}`),
    }
    return handler.call(command as unknown as CommandContext)
  }
}

const base = join(import.meta.dirname, 'fixtures/app')

let t: TestDatabase
let kernel: FakeKernel
let production = false

beforeAll(() => {
  t = useDatabase('sqlite', { driver: 'sqlite', database: ':memory:' })
})
afterAll(() => t.close())
beforeEach(async () => {
  await t.schema.dropAllTables()
  production = false
  kernel = new FakeKernel()
  const context: DatabaseCommandContext = {
    app: {
      basePath: (path = '') => join(base, path),
      databasePath: (path = '') => join(base, 'database', path),
      isProduction: () => production,
    },
    manager: () => t.db,
  }
  registerMigrationCommands(kernel as unknown as ConsoleKernel, context)
})

describe('migrate commands', () => {
  test('registers Laravel\'s migrate*, db:seed and make:migration commands, with their descriptions', () => {
    expect([...kernel.commands.keys()]).toEqual([
      'migrate', 'migrate:install', 'migrate:rollback', 'migrate:reset', 'migrate:refresh', 'migrate:fresh', 'migrate:status', 'db:seed',
      'make:migration',
    ])
    expect(Object.fromEntries(kernel.descriptions)).toEqual({
      migrate: 'Run the database migrations',
      'migrate:install': 'Create the migration repository',
      'migrate:rollback': 'Rollback the last database migration',
      'migrate:reset': 'Rollback all database migrations',
      'migrate:refresh': 'Reset and re-run all migrations',
      'migrate:fresh': 'Drop all tables and re-run all migrations',
      'migrate:status': 'Show the status of each migration',
      'db:seed': 'Seed the database with records',
      'make:migration': 'Create a new migration file',
    })
  })

  test('--seeder seeds without --seed (Laravel\'s needsSeeding), on migrate, migrate:fresh and migrate:refresh', async () => {
    expect(await kernel.run('migrate', { seeder: 'UserSeeder' })).toBe(0)
    expect(kernel.output).toContain('INFO Seeding database.')
    expect(await t.db.table('mig_users').count()).toBe(2)
    await kernel.run('migrate:fresh', { seeder: 'UserSeeder' })
    expect(await t.db.table('mig_users').count()).toBe(2)
    await kernel.run('migrate:refresh', { seeder: 'UserSeeder' })
    expect(await t.db.table('mig_users').count()).toBe(2)
    await kernel.run('migrate:fresh', { seeder: null, seed: false })
    expect(await t.db.table('mig_users').count()).toBe(0)
  })

  test('migrate --seed, then migrate:status', async () => {
    expect(await kernel.run('migrate', { seed: true })).toBe(0)
    expect(kernel.output).toContain('  2026_01_03_000000_add_votes_to_mig_users_table DONE')
    expect(kernel.output).toContain('  UserSeeder DONE')
    expect(await t.db.table('mig_users').count()).toBe(2)
    kernel.output = []
    await kernel.run('migrate:status', { path: ['database/migrations', 'database/more-migrations'] })
    expect(kernel.output).toEqual([
      '  2026_01_01_000000_create_mig_users_table [1] Ran',
      '  2026_01_02_000000_create_mig_posts_table [1] Ran',
      '  2026_01_03_000000_add_votes_to_mig_users_table [1] Ran',
      '  2026_02_01_000000_create_mig_tags_table Pending',
    ])
  })

  test('migrate:rollback --step, migrate:reset, migrate:refresh and migrate:fresh', async () => {
    await kernel.run('migrate')
    await kernel.run('migrate:rollback', { step: '1' })
    expect(await t.schema.hasColumn('mig_users', 'votes')).toBe(false)
    await kernel.run('migrate:reset')
    expect(await t.schema.hasTable('mig_users')).toBe(false)
    await kernel.run('migrate:refresh', { seed: true })
    expect(await t.db.table('mig_users').count()).toBe(2)
    await kernel.run('migrate:fresh')
    expect(await t.db.table('mig_users').count()).toBe(0)
  })

  test('seeding on another connection leaves the default connection following config', async () => {
    await kernel.run('migrate')
    const settings: DatabaseConfig = {
      default: 'main',
      connections: { main: { driver: 'sqlite', database: ':memory:' }, other: { driver: 'sqlite', database: ':memory:' } },
    }
    const manager = new DatabaseManagerImpl(() => settings)
    const context: DatabaseCommandContext = {
      app: { basePath: (path = '') => join(base, path), databasePath: (path = '') => join(base, 'database', path), isProduction: () => false },
      manager: () => manager,
    }
    const seed = async (database?: string) => {
      await t.db.table('mig_users').delete()
      await runSeeder(context, 'UserSeeder', () => undefined, database)
    }
    await seed('other')
    await seed()
    settings.default = 'other'
    expect(manager.getDefaultConnection()).toBe('other')
    manager.setDefaultConnection('main')
    await seed('other')
    expect(manager.getDefaultConnection()).toBe('main')
    await manager.disconnectAll()
  })

  test('db:seed runs DatabaseSeeder, or the class given', async () => {
    await kernel.run('migrate')
    expect(await kernel.run('db:seed')).toBe(0)
    expect(kernel.output).toContain('INFO Seeding database.')
    await t.db.table('mig_users').delete()
    await kernel.run('db:seed', {}, { class: 'Database\\Seeders\\UserSeeder' })
    expect(await t.db.table('mig_users').count()).toBe(2)
    await expect(kernel.run('db:seed', { class: 'MissingSeeder' })).rejects.toThrow('Seeder [MissingSeeder] not found')
  })

  test('in production the commands need --force; migrate:status without a migrations table fails', async () => {
    production = true
    expect(await kernel.run('migrate')).toBe(1)
    expect(kernel.output).toEqual(['ERROR Application in production. Use --force to run this command.'])
    expect(await t.schema.hasTable('mig_users')).toBe(false)
    expect(await kernel.run('migrate:status')).toBe(1)
    expect(await kernel.run('migrate', { force: true })).toBe(0)
    expect(await t.schema.hasTable('mig_users')).toBe(true)
    expect(await kernel.run('migrate:install')).toBe(0)
  })
})

describe('make:migration', () => {
  let app: string
  let maker: FakeKernel

  beforeEach(() => {
    app = mkdtempSync(join(import.meta.dirname, '.tmp-app-'))
    maker = new FakeKernel()
    registerMigrationCommands(maker as unknown as ConsoleKernel, {
      app: {
        basePath: (path = '') => join(app, path),
        databasePath: (path = '') => join(app, 'database', path),
        isProduction: () => false,
      },
      manager: () => t.db,
      // The generated files import from the framework bundle; here they run against the package itself.
      stubsImportSource: '@orieljs/database',
    })
  })
  afterEach(() => rmSync(app, { recursive: true, force: true }))

  const created = (): string[] => readdirSync(join(app, 'database/migrations'))
  const source = (file: string): string => readFileSync(join(app, 'database/migrations', file), 'utf8')

  test('guesses the table like Laravel\'s TableGuesser', () => {
    expect(guessTable('create_posts_table')).toEqual({ table: 'posts', create: true })
    expect(guessTable('create_posts')).toEqual({ table: 'posts', create: true })
    expect(guessTable('add_votes_to_users_table')).toEqual({ table: 'users', create: false })
    expect(guessTable('remove_votes_from_users_table')).toEqual({ table: 'users', create: false })
    expect(guessTable('change_status_in_orders')).toEqual({ table: 'orders', create: false })
    expect(guessTable('backfill_data')).toBeUndefined()
  })

  test('create_x_table writes a timestamped create migration that the Migrator runs and rolls back', async () => {
    expect(await maker.run('make:migration', {}, { name: 'create_gen_items_table' })).toBe(0)
    const [file] = created()
    expect(file).toMatch(/^\d{4}_\d{2}_\d{2}_\d{6}_create_gen_items_table\.ts$/)
    expect(maker.output).toEqual([`INFO Migration [database/migrations/${file}] created successfully.`])
    expect(source(file!)).toBe(`import { Migration, Schema } from '@orieljs/database'

export default class extends Migration {
  async up() {
    await Schema.create('gen_items', (table) => {
      table.id()
      table.timestamps()
    })
  }

  async down() {
    await Schema.dropIfExists('gen_items')
  }
}
`)
    expect(await maker.run('migrate')).toBe(0)
    expect(await t.schema.hasColumn('gen_items', 'created_at')).toBe(true)
    expect(await maker.run('migrate:rollback')).toBe(0)
    expect(await t.schema.hasTable('gen_items')).toBe(false)
  })

  test('--create and --table pick the create or update stub; other names get the blank stub', async () => {
    await maker.run('make:migration', { create: 'flights' }, { name: 'AddFlights' })
    await maker.run('make:migration', { table: 'users' }, { name: 'add_votes_to_users_table' })
    await maker.run('make:migration', {}, { name: 'add_votes_to_users_table_again' })
    await maker.run('make:migration', {}, { name: 'backfill_data' })
    const files = created()
    const byName = (suffix: string) => source(files.find((file) => file.endsWith(`_${suffix}.ts`))!)
    expect(byName('add_flights')).toContain("await Schema.create('flights', (table) => {")
    expect(byName('add_votes_to_users_table')).toContain("await Schema.table('users', (table) => {")
    expect(byName('add_votes_to_users_table')).not.toContain('dropIfExists')
    expect(byName('add_votes_to_users_table_again')).toContain("await Schema.table('users_table_again', (table) => {")
    expect(byName('backfill_data')).toBe(`import { Migration } from '@orieljs/database'

export default class extends Migration {
  async up() {
    //
  }

  async down() {
    //
  }
}
`)
    await maker.run('migrate')
    expect(await t.schema.hasTable('flights')).toBe(true)
  })

  test('--path writes elsewhere; the stubs import from @orieljs/framework by default', async () => {
    const plain = new FakeKernel()
    registerMigrationCommands(plain as unknown as ConsoleKernel, {
      app: { basePath: (path = '') => join(app, path), databasePath: (path = '') => join(app, 'database', path), isProduction: () => false },
      manager: () => t.db,
    })
    expect(await plain.run('make:migration', { path: 'database/other' }, { name: 'create_things_table' })).toBe(0)
    const [file] = readdirSync(join(app, 'database/other'))
    expect(readFileSync(join(app, 'database/other', file!), 'utf8')).toContain("import { Migration, Schema } from '@orieljs/framework'")
  })
})
