import { Connection, type ConnectionConfig } from '@orieljs/database'
import { describe } from 'vitest'

export type DriverName = 'sqlite' | 'pgsql' | 'mysql'

export interface DriverCase {
  name: DriverName
  /** undefined when the service's env var isn't set: the suite is skipped. */
  config: ConnectionConfig | undefined
}

/** SQLite in-memory always; Postgres and MySQL when DB_PG_URL / DB_MYSQL_URL are set (docker-compose.yml, CI). */
export const drivers: DriverCase[] = [
  { name: 'sqlite', config: { driver: 'sqlite', database: ':memory:' } },
  { name: 'pgsql', config: process.env.DB_PG_URL ? { driver: 'pgsql', url: process.env.DB_PG_URL } : undefined },
  { name: 'mysql', config: process.env.DB_MYSQL_URL ? { driver: 'mysql', url: process.env.DB_MYSQL_URL } : undefined },
]

/** Runs the same behavioural suite once per driver; skipped for a service that isn't configured. */
export function describeEachDriver(title: string, suite: (driver: DriverName, config: () => ConnectionConfig) => void): void {
  for (const { name, config } of drivers) {
    describe.skipIf(config === undefined)(`${title} [${name}]`, () => suite(name, () => config!))
  }
}

/** Compile-only connections: toSql() never connects, so grammar tests run without any service. */
export const compileOnly = (driver: DriverName): Connection =>
  new Connection(driver, driver === 'sqlite' ? { driver, database: ':memory:' } : { driver, url: `${driver}://localhost/none` })

/** An auto-increment big integer primary key column, in each driver's raw DDL. */
export function idColumn(driver: DriverName, name = 'id'): string {
  if (driver === 'pgsql') return `"${name}" bigserial primary key`
  if (driver === 'mysql') return `\`${name}\` bigint unsigned not null auto_increment primary key`
  return `"${name}" integer primary key autoincrement not null`
}

/** Quotes an identifier for raw DDL in tests. */
export const q = (driver: DriverName, name: string): string => (driver === 'mysql' ? `\`${name}\`` : `"${name}"`)

/**
 * A config whose tables can't collide with other test files running in parallel: on Postgres, a dedicated schema
 * (created on demand) through search_path. SQLite in-memory is private already. MySQL has no cheap equivalent (the CI
 * user can't create databases), so tests that drop every table skip MySQL.
 */
export async function isolatedConfig(driver: DriverName, config: ConnectionConfig, schema: string): Promise<ConnectionConfig> {
  if (driver !== 'pgsql') return config
  const admin = new Connection('admin', config)
  await admin.statement(`create schema if not exists "${schema}"`)
  await admin.disconnect()
  return { ...config, search_path: schema }
}
