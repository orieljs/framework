import { existsSync, readdirSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Connection } from '../Connection'
import type { DatabaseManagerImpl } from '../DatabaseManager'
import { LogicError } from '../errors'
import { assertSqliteForeignKeys, sqliteForeignKeysEnabled } from '../Schema/SqliteTableRebuild'
import { Migration } from './Migration'
import { MigrationRepository } from './MigrationRepository'

/** Why a SQLite migration's foreign key check can fail where the same changes pass with foreign keys on. */
const SQLITE_MIGRATION_HINT =
  "SQLite runs a migration with foreign keys off, so ON DELETE and ON UPDATE actions don't run in it: change the child rows first, or set withinTransaction = false."

const MIGRATION_FILE = /^(?!.*\.d\.[mc]?ts$).+\.(ts|js|mts|mjs)$/

export interface MigrationStatus {
  name: string
  ran: boolean
  batch: number | undefined
}

export interface MigratorOptions {
  /** Run each migration in its own batch (migrate --step). */
  step?: boolean
}

export interface RollbackOptions {
  /** Roll back this many migrations instead of the last batch. */
  step?: number
  /** Roll back one batch by number. */
  batch?: number
}

/**
 * Runs database/migrations/*.ts in file-name order and records them in the migrations table
 * (Laravel's Migrator). Output lines go to `output`.
 */
export class Migrator {
  private connectionName: string | undefined

  constructor(
    protected readonly manager: DatabaseManagerImpl,
    protected readonly output: (line: string) => void = () => undefined,
  ) {}

  /** Use another connection for the repository and for migrations that don't name one (--database). */
  setConnection(name: string | undefined): this {
    this.connectionName = name
    return this
  }

  getConnection(): Connection {
    return this.manager.connection(this.connectionName)
  }

  getRepository(): MigrationRepository {
    return new MigrationRepository(this.getConnection(), this.manager.migrationsTable())
  }

  /** migration name (file name without extension) → absolute path, sorted by name across all paths. */
  getMigrationFiles(paths: readonly string[]): Map<string, string> {
    const files: Array<[string, string]> = []
    for (const path of paths) {
      if (!existsSync(path)) continue
      for (const file of readdirSync(path)) {
        if (MIGRATION_FILE.test(file)) files.push([basename(file, extname(file)), join(path, file)])
      }
    }
    return new Map(files.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
  }

  /** Creates the migrations table when it doesn't exist yet. */
  async ensureRepository(): Promise<MigrationRepository> {
    const repository = this.getRepository()
    if (!(await repository.repositoryExists())) await repository.createRepository()
    return repository
  }

  /** Runs every pending migration in one new batch (or one batch each with step). Returns their names. */
  async run(paths: readonly string[], options: MigratorOptions = {}): Promise<string[]> {
    const repository = await this.ensureRepository()
    const ran = new Set(await repository.getRan())
    const pending = [...this.getMigrationFiles(paths)].filter(([name]) => !ran.has(name))
    if (!pending.length) {
      this.output('Nothing to migrate.')
      return []
    }
    let batch = await repository.getNextBatchNumber()
    this.output('Running migrations.')
    for (const [name, file] of pending) {
      await this.runMigration(await this.resolve(file), 'up')
      await repository.log(name, batch)
      this.output(`  ${name} DONE`)
      if (options.step) batch++
    }
    return pending.map(([name]) => name)
  }

  /** Rolls back the last batch (or the last `step` migrations, or one batch). Returns the names rolled back. */
  async rollback(paths: readonly string[], options: RollbackOptions = {}): Promise<string[]> {
    const repository = await this.ensureRepository()
    const records = options.step
      ? await repository.getMigrations(options.step)
      : options.batch
        ? await repository.getMigrationsByBatch(options.batch)
        : await repository.getLast()
    if (!records.length) {
      this.output('Nothing to rollback.')
      return []
    }
    this.output('Rolling back migrations.')
    return this.rollDown(paths, records.map((record) => record.migration), repository)
  }

  /** Rolls back every migration, newest first. */
  async reset(paths: readonly string[]): Promise<string[]> {
    const repository = await this.ensureRepository()
    const ran = (await repository.getRan()).reverse()
    if (!ran.length) {
      this.output('Nothing to rollback.')
      return []
    }
    this.output('Rolling back migrations.')
    return this.rollDown(paths, ran, repository)
  }

  /** Drops every table, then runs every migration (migrate:fresh). */
  async fresh(paths: readonly string[]): Promise<string[]> {
    await this.getConnection().getSchemaBuilder().dropAllTables()
    this.output('Dropping all tables DONE')
    return this.run(paths)
  }

  /** Every migration file and every recorded migration, with its batch (all pending without a migrations table). */
  async status(paths: readonly string[]): Promise<MigrationStatus[]> {
    const repository = this.getRepository()
    const batches = (await repository.repositoryExists()) ? await repository.getMigrationBatches() : {}
    const names = new Set([...this.getMigrationFiles(paths).keys(), ...Object.keys(batches)])
    return [...names].sort().map((name) => ({ name, ran: name in batches, batch: batches[name] }))
  }

  /** Imports a migration file; its default export is a Migration class (or instance). */
  async resolve(file: string): Promise<Migration> {
    const module = (await import(pathToFileURL(file).href)) as { default?: unknown }
    const exported = module.default
    const migration = typeof exported === 'function' ? new (exported as new () => unknown)() : exported
    if (!(migration instanceof Migration)) {
      throw new LogicError(`Migration [${basename(file)}] must default-export a class extending Migration.`)
    }
    return migration
  }

  private async rollDown(paths: readonly string[], names: string[], repository: MigrationRepository): Promise<string[]> {
    const files = this.getMigrationFiles(paths)
    const rolledBack: string[] = []
    for (const name of names) {
      const file = files.get(name)
      if (!file) {
        this.output(`  ${name} Migration not found`)
        continue
      }
      await this.runMigration(await this.resolve(file), 'down')
      await repository.delete(name)
      this.output(`  ${name} DONE`)
      rolledBack.push(name)
    }
    return rolledBack
  }

  /** Runs up/down on the migration's connection (made the default meanwhile), in a transaction where DDL allows it. */
  private async runMigration(migration: Migration, method: 'up' | 'down'): Promise<void> {
    const name = migration.connection ?? this.connectionName
    await this.manager.usingConnection(name, async () => {
      const connection = this.manager.connection(name)
      const run = async () => {
        await migration[method]()
      }
      if (connection.getDriverName() === 'sqlite') await this.runOnSqlite(connection, migration, run)
      else if (migration.withinTransaction && connection.getDriverName() !== 'mysql') await connection.transaction(run)
      else await run()
    })
  }

  /**
   * SQLite's order for a migration in a transaction: foreign keys off before the transaction (SQLite ignores the pragma
   * inside one, and a table rebuild would otherwise run the ON DELETE actions of the tables that reference it), the
   * migration, a foreign key check before the commit (rows that break a key fail the migration), then foreign keys back
   * on. A migration outside a transaction runs with foreign keys as they are, so its ON DELETE and ON UPDATE actions
   * run; a table rebuild in it turns them off around itself and checks the table.
   */
  private async runOnSqlite(connection: Connection, migration: Migration, run: () => Promise<void>): Promise<void> {
    if (!migration.withinTransaction) return run()
    const toggle = connection.transactionLevel() === 0 && (await sqliteForeignKeysEnabled(connection))
    if (toggle) await connection.statement('PRAGMA foreign_keys = OFF')
    try {
      await connection.transaction(async () => {
        await run()
        if (toggle) await assertSqliteForeignKeys(connection, undefined, SQLITE_MIGRATION_HINT)
      })
    } finally {
      if (toggle) await connection.statement('PRAGMA foreign_keys = ON')
    }
  }
}
