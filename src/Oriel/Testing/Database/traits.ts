import { ConfigRepository, ConsoleKernel, DatabaseManager, type Application, type DatabaseConnection } from '@orieljs/contracts'
import type { InteractsWithApplication, TestTrait } from '../Concerns/InteractsWithApplication'

/** Options a test case may declare (InteractsWithDatabase declares them): Laravel's $seed, $seeder, $connectionsToTransact. */
export interface DatabaseTestOptions {
  seed?: boolean
  seeder?: string
  connectionsToTransact?: Array<string | undefined>
  /**
   * Replaces the once-per-process `migrate:fresh` that RefreshDatabase runs on a file or server database, for a test
   * case that must not wipe the whole database. It must leave the schema migrated, and seeded when seed/seeder ask
   * for it. (Laravel's migrateFreshUsing() returns options for migrate:fresh; here it replaces the command.)
   */
  migrateFreshUsing?(): void | Promise<void>
}

type DatabaseTest = InteractsWithApplication & DatabaseTestOptions

/** Laravel's RefreshDatabaseState: the schema is migrated once per process (per worker). */
export const RefreshDatabaseState = { migrated: false }

/** Runs a console command through the ConsoleKernel contract; a non-zero exit fails the test with its output. */
export async function runCommand(app: Application, command: string, parameters: Record<string, unknown> = {}): Promise<void> {
  if (!app.bound(ConsoleKernel)) throw new Error(`Running [${command}] needs the Console component (ConsoleKernel is not bound).`)
  const kernel = app.make(ConsoleKernel)
  const code = await kernel.call(command, parameters)
  if (code !== 0) throw new Error(`[${command}] failed with exit code ${code}:\n${kernel.output()}`)
}

/** Laravel's migrateUsing()/migrateFreshUsing(): a --seeder class alone seeds; otherwise --seed when $seed is set. */
function seedOptions(test: DatabaseTest): Record<string, unknown> {
  if (test.seeder !== undefined) return { '--seeder': test.seeder }
  return test.seed === true ? { '--seed': true } : {}
}

/** Laravel's usingInMemoryDatabase(): the default connection's database is ':memory:'. */
export function usingInMemoryDatabase(app: Application): boolean {
  const config = app.make(ConfigRepository)
  const name = config.get<string | undefined>('database.default')
  return name !== undefined && config.get(`database.connections.${name}.database`) === ':memory:'
}

function connectionsOf(test: DatabaseTest): DatabaseConnection[] {
  const db = test.app.make(DatabaseManager)
  return (test.connectionsToTransact ?? [undefined]).map((name) => db.connection(name))
}

/**
 * Laravel's beginDatabaseTransaction(): a transaction on each connection, held open for the whole test. Teardown
 * rolls each connection back to the level it had before, so a transaction the test left open is undone too.
 */
async function beginTransactions(test: DatabaseTest, connections: DatabaseConnection[]): Promise<void> {
  const levels = connections.map((connection) => connection.transactionLevel())
  for (const connection of connections) await connection.beginTransaction()
  test.beforeApplicationDestroyed(async () => {
    for (const [index, connection] of [...connections.entries()].reverse()) await rollBackTo(connection, levels[index] ?? 0)
  })
}

async function rollBackTo(connection: DatabaseConnection, level: number): Promise<void> {
  let current = connection.transactionLevel()
  while (current > level) {
    await connection.rollBack()
    const next = connection.transactionLevel()
    if (next >= current) return // the connection didn't unwind (it was closed); don't spin
    current = next
  }
}

/**
 * Laravel's RefreshDatabase.
 * - In-memory SQLite: every test's new application has an empty database, so it just runs `migrate`.
 * - Otherwise: `migrate:fresh` once per process (or the test's own migrateFreshUsing()), then each test runs inside a
 *   transaction that is rolled back.
 */
export const RefreshDatabase: TestTrait = {
  async setUp(test: DatabaseTest) {
    if (usingInMemoryDatabase(test.app)) return runCommand(test.app, 'migrate', seedOptions(test))
    if (!RefreshDatabaseState.migrated) {
      if (test.migrateFreshUsing !== undefined) await test.migrateFreshUsing()
      else await runCommand(test.app, 'migrate:fresh', seedOptions(test))
      RefreshDatabaseState.migrated = true
    }
    await beginTransactions(test, connectionsOf(test))
  },
}

/** Laravel's DatabaseMigrations: `migrate:fresh` before each test, `migrate:rollback` after it. */
export const DatabaseMigrations: TestTrait = {
  async setUp(test: DatabaseTest) {
    await runCommand(test.app, 'migrate:fresh', seedOptions(test))
    test.beforeApplicationDestroyed(() => runCommand(test.app, 'migrate:rollback'))
  },
}

/** Laravel's DatabaseTransactions: each test runs in a transaction that is rolled back (no migrations). */
export const DatabaseTransactions: TestTrait = {
  async setUp(test: DatabaseTest) {
    await beginTransactions(test, connectionsOf(test))
  },
}
