import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Application, Connection, Container, Hash } from '@orieljs/framework'
import { ConfigRepository, DatabaseManager, type Application as AppContract } from '@orieljs/framework/contracts'
import { DatabaseMigrations, TestCase, type TestTrait } from '@orieljs/framework/testing'
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest'
import { User } from '../fixtures/app/app/Models/User'
import { AppServiceProvider } from '../fixtures/app/app/Providers/AppServiceProvider'

export const FIXTURE = join(import.meta.dirname, '..', 'fixtures', 'app')

/** The fixture application booted for a test: every framework provider, the app provider and the fixture's routes. */
export class IntegrationTest extends TestCase {
  static override hooks = { beforeEach, afterEach }
  #storage: string | undefined

  override createApplication() {
    return Application.configure({ basePath: FIXTURE })
      .withRouting({ web: 'routes/web.ts', api: 'routes/api.ts', console: 'routes/console.ts', health: '/up' })
      .withProviders([AppServiceProvider])
      .create()
  }

  protected override async defineEnvironment(app: AppContract): Promise<void> {
    this.#storage = mkdtempSync(join(tmpdir(), 'oriel-integration-'))
    const config = app.make(ConfigRepository)
    config.set('filesystems.disks.local.root', join(this.#storage, 'app'))
    config.set('logging.channels.single.path', join(this.#storage, 'oriel.log'))
    config.set('cache.stores.file.path', join(this.#storage, 'cache'))
    await this.configureDatabase(app)
  }

  /** The database settings a variant changes; the base app uses the testing environment's SQLite. */
  protected configureDatabase(_app: AppContract): void | Promise<void> {}

  override async tearDown(): Promise<void> {
    await super.tearDown()
    if (this.#storage) rmSync(this.#storage, { recursive: true, force: true })
    this.#storage = undefined
  }

  /** A user with a hashed password ('secret'). */
  async user(attributes: Record<string, unknown> = {}): Promise<User> {
    return User.create({
      name: 'Ann',
      email: `ann${Math.random()}@example.com`,
      password: await Hash.make('secret'),
      ...attributes,
    })
  }
}

/** The database name in a connection URL. The testing environment's DB_DATABASE=':memory:' would otherwise make RefreshDatabase treat the server as in-memory. */
function databaseName(url: string | undefined): string {
  return new URL(url ?? '').pathname.slice(1)
}

/** Every table the fixture's migrations create, and the migrations table the MySQL variant uses. */
export const FIXTURE_TABLES = [
  'users',
  'password_reset_tokens',
  'sessions',
  'cache',
  'cache_locks',
  'jobs',
  'job_batches',
  'failed_jobs',
  'personal_access_tokens',
  'notifications',
  'posts',
  'visits',
]
export const MYSQL_MIGRATIONS_TABLE = 'it_migrations'
/**
 * The Postgres schema the fixture lives in: migrate:fresh only drops the tables of the current schema. Each vitest
 * worker gets its own, so test files running in parallel never drop each other's tables.
 */
export function pgSchema(): string {
  return `oriel_it_${process.env.VITEST_POOL_ID ?? '0'}`
}

/** The MySQL named lock that keeps test files from using the shared database's fixture tables at the same time. */
export const MYSQL_LOCK = 'oriel_it'
const MYSQL_LOCK_TIMEOUT_SECONDS = 180
/** The hook timeout for taking the lock: above the lock wait, so a waiter gets the clear error below, not a generic timeout. */
const MYSQL_LOCK_HOOK_TIMEOUT_MS = (MYSQL_LOCK_TIMEOUT_SECONDS + 20) * 1000

/** The same app on Postgres, in its own schema so `migrate:fresh` never touches the shared database's other tables. */
export class PostgresIntegrationTest extends IntegrationTest {
  constructor() {
    super()
    // Files in one worker run one after another, so nothing else uses this worker's schema; it doesn't pile up.
    afterAll(async () => {
      const admin = new Connection('admin', { driver: 'pgsql', url: process.env.DB_PG_URL })
      try {
        await admin.statement(`drop schema if exists "${pgSchema()}" cascade`)
      } finally {
        await admin.disconnect()
      }
    })
  }

  protected override async configureDatabase(app: AppContract): Promise<void> {
    const url = process.env.DB_PG_URL
    const admin = new Connection('admin', { driver: 'pgsql', url })
    try {
      await admin.statement(`create schema if not exists "${pgSchema()}"`)
    } finally {
      await admin.disconnect()
    }
    const config = app.make(ConfigRepository)
    config.set('database.default', 'pgsql')
    config.set('database.connections.pgsql.url', url)
    config.set('database.connections.pgsql.database', databaseName(url))
    config.set('database.connections.pgsql.search_path', pgSchema())
    config.set('queue.batching.database', 'pgsql')
    config.set('queue.failed.database', 'pgsql')
  }
}

/**
 * The same app on MySQL. The shared server's user can't create a database, so RefreshDatabase's `migrate:fresh` (which
 * drops every table) is replaced: only the fixture's own tables are dropped, then migrated; they are dropped again
 * when the file's tests are done.
 */
export class MysqlIntegrationTest extends IntegrationTest {
  /** A dedicated connection whose pinned session holds the named lock (locks belong to a session, not a pool). */
  #lock: Connection | undefined
  #acquiring: Promise<void> | undefined

  constructor() {
    super()
    // A beforeAll with its own timeout: a waiter may need longer than the default hook timeout.
    beforeAll(() => this.acquireLock(), MYSQL_LOCK_HOOK_TIMEOUT_MS)
    afterAll(async () => {
      try {
        // An acquire the hook gave up on may still succeed; wait for it so its lock is released below.
        await this.#acquiring?.catch(() => undefined)
        // Without the lock another file may be using the tables.
        if (this.#lock) await this.dropFixtureTables()
      } finally {
        await this.releaseLock()
      }
    })
  }

  /**
   * Holds MySQL's named lock from the file's beforeAll until afterAll: the fixture tables are shared by every worker and
   * process, so only one file uses them at a time. The lock is dropped by the server if the process dies.
   */
  private acquireLock(): Promise<void> {
    this.#acquiring ??= this.takeLock()
    return this.#acquiring
  }

  private async takeLock(): Promise<void> {
    const lock = new Connection('lock', { driver: 'mysql', url: process.env.DB_MYSQL_URL })
    try {
      // A pinned transaction keeps every query on one session; GET_LOCK is bound to that session.
      await lock.beginTransaction()
      const [row] = await lock.select<{ got: number | string | null }>('select get_lock(?, ?) as got', [
        MYSQL_LOCK,
        MYSQL_LOCK_TIMEOUT_SECONDS,
      ])
      if (Number(row?.got) !== 1) {
        throw new Error(`Timed out after ${MYSQL_LOCK_TIMEOUT_SECONDS}s waiting for the MySQL lock '${MYSQL_LOCK}' held by another test file.`)
      }
    } catch (error) {
      await lock.disconnect()
      throw error
    }
    this.#lock = lock
  }

  private async releaseLock(): Promise<void> {
    const lock = this.#lock
    this.#lock = undefined
    if (!lock) return
    try {
      await lock.select('select release_lock(?) as released', [MYSQL_LOCK])
      await lock.rollBack()
    } finally {
      await lock.disconnect()
    }
  }

  protected override configureDatabase(app: AppContract): void {
    const config = app.make(ConfigRepository)
    config.set('database.default', 'mysql')
    config.set('database.connections.mysql.url', process.env.DB_MYSQL_URL)
    config.set('database.connections.mysql.database', databaseName(process.env.DB_MYSQL_URL))
    config.set('database.migrations.table', MYSQL_MIGRATIONS_TABLE)
    config.set('queue.batching.database', 'mysql')
    config.set('queue.failed.database', 'mysql')
  }

  /** RefreshDatabase's replacement for `migrate:fresh`: seeds like it does (`seeder` alone, otherwise `seed`). */
  async migrateFreshUsing(): Promise<void> {
    await this.dropTables(this.app)
    const seeding = this.seeder !== undefined ? { '--seeder': this.seeder } : this.seed ? { '--seed': true } : {}
    await this.artisan('migrate', seeding).assertExitCode(0)
  }

  /**
   * DatabaseMigrations runs `migrate:fresh` itself, which on MySQL drops every table of the shared database, and it
   * bypasses migrateFreshUsing(). Refuse it before anything runs.
   */
  override async setUp(): Promise<void> {
    const traits = [...this.uses, ...((this as unknown as { extraTraits: TestTrait[] }).extraTraits ?? [])]
    if (traits.includes(DatabaseMigrations)) {
      throw new Error(
        'MysqlIntegrationTest cannot use DatabaseMigrations: it runs migrate:fresh, which drops every table in the shared MySQL database. Use RefreshDatabase.',
      )
    }
    if (!this.#lock) throw new Error('The MySQL lock is not held: its beforeAll did not complete.')
    await super.setUp()
  }

  private async dropTables(app: AppContract): Promise<void> {
    const schema = (app.make(DatabaseManager).connection() as unknown as Connection).getSchemaBuilder()
    await schema.withoutForeignKeyConstraints(async () => {
      for (const table of [...FIXTURE_TABLES, MYSQL_MIGRATIONS_TABLE]) await schema.dropIfExists(table)
    })
  }

  private async dropFixtureTables(): Promise<void> {
    const app = await this.createApplication()
    try {
      await this.configureDatabase(app)
      await this.dropTables(app)
      await app.make(DatabaseManager).disconnect()
    } finally {
      if (Container.getInstance() === app) Container.setInstance(undefined)
    }
  }
}
