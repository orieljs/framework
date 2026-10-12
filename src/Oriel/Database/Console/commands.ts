import { existsSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Application, CommandContext, ConsoleKernel } from '@orieljs/contracts'
import type { DatabaseManagerImpl } from '../DatabaseManager'
import { LogicError } from '../errors'
import { MigrationCreator } from '../Migrations/MigrationCreator'
import { Migrator } from '../Migrations/Migrator'
import type { ModelRegistry } from '../ModelRegistry'
import { Seeder } from '../Seeder'
import { TypeGenerator } from '../Types/TypeGenerator'

/** The parts of the application and database the commands need (resolved lazily, when a command runs). */
export interface DatabaseCommandContext {
  app: Pick<Application, 'basePath' | 'databasePath' | 'isProduction'>
  manager(): DatabaseManagerImpl
  /** The discovered models. When given, model:types works and migrate regenerates the types outside production. */
  models?(): Promise<ModelRegistry>
  /** The package generated types import from (default '@orieljs/framework'). */
  typesImportSource?: string
  /** The package make:migration's stubs import from (default '@orieljs/framework'). */
  stubsImportSource?: string
}

type Handler = (command: CommandContext) => Promise<number>

const text = (value: unknown): string | undefined => (typeof value === 'string' && value !== '' ? value : undefined)
const list = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : text(value) ? [String(value)] : [])
const integer = (value: unknown): number => {
  const number = Number(value ?? 0)
  return Number.isInteger(number) && number > 0 ? number : 0
}

/** A closure command with Laravel's description (shown by `oriel list`). */
function define(kernel: ConsoleKernel, signature: string, description: string, handler: Handler): void {
  kernel
    .command(signature, async function (this: CommandContext) {
      return handler(this)
    })
    .purpose(description)
}

/** Laravel's ConfirmableTrait without the prompt: in production the command needs --force. */
function confirmToProceed(context: DatabaseCommandContext, command: CommandContext): boolean {
  if (!context.app.isProduction() || command.option('force') === true) return true
  command.error('Application in production. Use --force to run this command.')
  return false
}

/** --path values (relative to the base path), or database/migrations. */
function migrationPaths(context: DatabaseCommandContext, command: CommandContext): string[] {
  const paths = list(command.option('path'))
  if (!paths.length) return [context.app.databasePath('migrations')]
  return paths.map((path) => (isAbsolute(path) ? path : context.app.basePath(path)))
}

function migrator(context: DatabaseCommandContext, command: CommandContext): Migrator {
  return new Migrator(context.manager(), (line) => command.line(line)).setConnection(text(command.option('database')))
}

/** Imports database/seeders/<Class>.ts and runs it (default export or the export named after the class). */
export async function runSeeder(context: DatabaseCommandContext, className: string, output: (line: string) => void, database?: string): Promise<void> {
  const name = className.split('\\').pop()!
  const file = ['ts', 'js', 'mts', 'mjs'].map((extension) => context.app.databasePath(join('seeders', `${name}.${extension}`))).find(existsSync)
  if (!file) throw new LogicError(`Seeder [${name}] not found in ${context.app.databasePath('seeders')}.`)
  const module = (await import(pathToFileURL(file).href)) as Record<string, unknown>
  const exported = module.default ?? module[name]
  const seeder = typeof exported === 'function' ? new (exported as new () => unknown)() : exported
  if (!(seeder instanceof Seeder)) throw new LogicError(`Seeder [${name}] must export a class extending Seeder.`)
  await context.manager().usingConnection(database, () => seeder.setOutput(output).invoke())
}

/** Writes types/models.d.ts for the discovered models; returns the path relative to the base path. */
export async function generateModelTypes(context: DatabaseCommandContext): Promise<string | undefined> {
  if (!context.models) return undefined
  const outputFile = context.app.basePath(join('types', 'models.d.ts'))
  await new TypeGenerator({ outputFile, importSource: context.typesImportSource }).write((await context.models()).all())
  return relative(context.app.basePath(), outputFile)
}

/** After migrate, migrate:fresh and migrate:refresh: regenerates the model types, for apps that keep them (types/). */
async function writeModelTypes(context: DatabaseCommandContext, command: CommandContext): Promise<void> {
  if (context.app.isProduction() || !existsSync(context.app.basePath('types'))) return
  const written = await generateModelTypes(context)
  if (written) command.line(`Model types written to ${written}.`)
}

/** Laravel's needsSeeding(): --seed, or a --seeder class on its own. */
async function seedIfRequested(context: DatabaseCommandContext, command: CommandContext): Promise<void> {
  const seeder = text(command.option('seeder'))
  if (command.option('seed') !== true && seeder === undefined) return
  command.info('Seeding database.')
  await runSeeder(context, seeder ?? 'DatabaseSeeder', (line) => command.line(line), text(command.option('database')))
}

/** The migrate*, migrate:install, db:seed and make:migration commands (closure commands, PC1). */
export function registerMigrationCommands(kernel: ConsoleKernel, context: DatabaseCommandContext): void {
  define(kernel, 'migrate {--database=} {--force} {--path=*} {--seed} {--seeder=} {--step}', 'Run the database migrations', async (command) => {
    if (!confirmToProceed(context, command)) return 1
    await migrator(context, command).run(migrationPaths(context, command), { step: command.option('step') === true })
    await seedIfRequested(context, command)
    await writeModelTypes(context, command)
    return 0
  })

  define(kernel, 'migrate:install {--database=}', 'Create the migration repository', async (command) => {
    const repository = migrator(context, command).getRepository()
    if (!(await repository.repositoryExists())) await repository.createRepository()
    command.info('Migration table created successfully.')
    return 0
  })

  define(kernel, 'migrate:rollback {--database=} {--force} {--path=*} {--step=0} {--batch=0}', 'Rollback the last database migration', async (command) => {
    if (!confirmToProceed(context, command)) return 1
    await migrator(context, command).rollback(migrationPaths(context, command), {
      step: integer(command.option('step')),
      batch: integer(command.option('batch')),
    })
    return 0
  })

  define(kernel, 'migrate:reset {--database=} {--force} {--path=*}', 'Rollback all database migrations', async (command) => {
    if (!confirmToProceed(context, command)) return 1
    await migrator(context, command).reset(migrationPaths(context, command))
    return 0
  })

  define(kernel, 'migrate:refresh {--database=} {--force} {--path=*} {--seed} {--seeder=} {--step=0}', 'Reset and re-run all migrations', async (command) => {
    if (!confirmToProceed(context, command)) return 1
    const instance = migrator(context, command)
    const paths = migrationPaths(context, command)
    const step = integer(command.option('step'))
    if (step) await instance.rollback(paths, { step })
    else await instance.reset(paths)
    await instance.run(paths)
    await seedIfRequested(context, command)
    await writeModelTypes(context, command)
    return 0
  })

  define(kernel, 'migrate:fresh {--database=} {--force} {--path=*} {--seed} {--seeder=}', 'Drop all tables and re-run all migrations', async (command) => {
    if (!confirmToProceed(context, command)) return 1
    await migrator(context, command).fresh(migrationPaths(context, command))
    await seedIfRequested(context, command)
    await writeModelTypes(context, command)
    return 0
  })

  define(kernel, 'migrate:status {--database=} {--path=*}', 'Show the status of each migration', async (command) => {
    const instance = migrator(context, command)
    if (!(await instance.getRepository().repositoryExists())) {
      command.error('Migration table not found.')
      return 1
    }
    for (const status of await instance.status(migrationPaths(context, command))) {
      command.line(status.ran ? `  ${status.name} [${status.batch}] Ran` : `  ${status.name} Pending`)
    }
    return 0
  })

  define(kernel, 'db:seed {class?} {--class=DatabaseSeeder} {--database=} {--force}', 'Seed the database with records', async (command) => {
    if (!confirmToProceed(context, command)) return 1
    command.info('Seeding database.')
    const className = text(command.argument('class')) ?? text(command.option('class')) ?? 'DatabaseSeeder'
    await runSeeder(context, className, (line) => command.line(line), text(command.option('database')))
    return 0
  })

  const makeMigration =
    'make:migration {name : The name of the migration} {--create= : The table to be created} ' +
    '{--table= : The table to migrate} {--path= : The location where the migration file should be created}'
  define(kernel, makeMigration, 'Create a new migration file', async (command) => {
    const name = text(command.argument('name'))
    if (name === undefined) {
      command.error('Not enough arguments (missing: "name").')
      return 1
    }
    const path = text(command.option('path'))
    const directory = path === undefined ? context.app.databasePath('migrations') : isAbsolute(path) ? path : context.app.basePath(path)
    const file = new MigrationCreator().create(name, directory, {
      create: text(command.option('create')),
      table: text(command.option('table')),
      importSource: context.stubsImportSource,
    })
    command.info(`Migration [${relative(context.app.basePath(), file)}] created successfully.`)
    return 0
  })
}

/** model:types: regenerates types/models.d.ts from the database schema and the discovered models. */
export function registerModelTypesCommand(kernel: ConsoleKernel, context: DatabaseCommandContext): void {
  define(kernel, 'model:types', "Generate TypeScript types for the application's models", async (command) => {
    const written = await generateModelTypes(context)
    if (!written) {
      command.error('No models registry is available: is DatabaseServiceProvider registered?')
      return 1
    }
    command.info(`Model types written to ${written}.`)
    return 0
  })
}
