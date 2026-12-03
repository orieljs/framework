import { importOptional } from '@orieljs/support'
import { CompiledQuery, MysqlDialect, PostgresDialect, SqliteDialect, type Dialect } from 'kysely'
import type { DriverName } from '@orieljs/contracts'
import { DatabaseConfigError } from '../errors'
import { openSqlite, SQLITE_JOURNAL_MODES, SQLITE_SYNCHRONOUS, type SqliteJournalMode, type SqlitePragmas, type SqliteSynchronous } from './SqliteDatabase'

/** One entry of `config('database.connections')`, in Laravel's config/database.php shape. */
export interface ConnectionConfig {
  driver: DriverName
  url?: string
  database?: string
  host?: string
  port?: string | number
  username?: string
  password?: string
  charset?: string
  collation?: string
  /** pgsql only. */
  search_path?: string
  /** sqlite only. Defaults to true, like Laravel's DB_FOREIGN_KEYS. */
  foreign_key_constraints?: boolean
  /** sqlite only: SQLite's journal mode. Missing: 'wal'; null: SQLite's own. */
  journal_mode?: SqliteJournalMode | null
  /** sqlite only. Missing: 'normal' when the file is in WAL mode, else SQLite's own; null: SQLite's own. */
  synchronous?: SqliteSynchronous | null
  /** sqlite only: milliseconds to wait for a lock. Missing: 5000; null: the driver's own. */
  busy_timeout?: number | null
  pool?: { max?: number }
}

const PG_INT8 = 20
const PG_DATE = 1082
const PG_TIMESTAMP = 1114
const PG_TIMESTAMPTZ = 1184

/**
 * The mysql2 pool options for a connection. When `url` is set its parts (host, port, user, password,
 * database) win over the individual keys, like Laravel; keys it leaves out fall back to the config.
 */
export function mysqlPoolOptions(config: ConnectionConfig): Record<string, unknown> {
  const options: Record<string, unknown> = {}
  if (config.url) {
    try {
      const url = new URL(config.url)
      const decoded = (value: string) => (value ? decodeURIComponent(value) : undefined)
      Object.assign(options, {
        host: url.hostname || undefined,
        port: url.port ? Number(url.port) : undefined,
        database: decoded(url.pathname.slice(1)),
        user: decoded(url.username),
        password: decoded(url.password),
      })
      // Query parameters are mysql2 options; like mysql2 itself, JSON-parse the value when it is JSON.
      for (const [key, value] of [...url.searchParams.entries()]) {
        try {
          options[key] = JSON.parse(value)
        } catch {
          options[key] = value
        }
      }
    } catch {
      throw new DatabaseConfigError('Invalid database url.')
    }
  }
  const fallbacks = {
    host: config.host,
    port: config.port === undefined || config.port === '' ? undefined : Number(config.port),
    database: config.database,
    user: config.username,
    password: config.password,
    charset: config.charset ?? 'utf8mb4',
    connectionLimit: config.pool?.max ?? 10,
    dateStrings: true,
    supportBigNumbers: true,
    timezone: 'Z',
  }
  for (const [key, value] of Object.entries(fallbacks)) options[key] ??= value
  return options
}

const quoted = (values: readonly string[]) => `${values.slice(0, -1).map((value) => `'${value}'`).join(', ')} or '${values.at(-1)}'`

/** A sqlite connection's journal_mode, synchronous and busy_timeout, checked: they go into the PRAGMA text. */
function sqlitePragmas(config: ConnectionConfig): SqlitePragmas {
  const pick = <T extends string>(key: 'journal_mode' | 'synchronous', allowed: readonly T[]): T | null | undefined => {
    const value: unknown = config[key]
    if (value === undefined || value === null) return value
    const lower = typeof value === 'string' ? value.toLowerCase() : value
    if (!allowed.includes(lower as T)) {
      throw new DatabaseConfigError(`The sqlite connection's ${key} is ${JSON.stringify(value)}: it is ${quoted(allowed)}, or null for SQLite's own.`)
    }
    return lower as T
  }
  const busyTimeout: unknown = config.busy_timeout
  if (busyTimeout !== undefined && busyTimeout !== null && !(Number.isInteger(busyTimeout) && (busyTimeout as number) >= 0)) {
    throw new DatabaseConfigError(`The sqlite connection's busy_timeout is ${JSON.stringify(busyTimeout)}: it is milliseconds (a whole number, 0 or more), or null for the driver's own.`)
  }
  return {
    journalMode: pick('journal_mode', SQLITE_JOURNAL_MODES),
    synchronous: pick('synchronous', SQLITE_SYNCHRONOUS),
    busyTimeout: busyTimeout as number | null | undefined,
  }
}

/** Builds the Kysely dialect for a connection. Driver modules are imported lazily, on the first query. */
export function createDialect(config: ConnectionConfig): Dialect {
  switch (config.driver) {
    case 'sqlite': {
      const foreignKeys = config.foreign_key_constraints ?? true
      const pragmas = sqlitePragmas(config)
      return new SqliteDialect({
        database: () => openSqlite(config.database ?? ':memory:', pragmas),
        onCreateConnection: async (connection) => {
          await connection.executeQuery(CompiledQuery.raw(`PRAGMA foreign_keys = ${foreignKeys ? 'ON' : 'OFF'}`))
        },
      })
    }
    case 'pgsql':
      return new PostgresDialect({
        pool: async () => {
          const { default: pg } = await importOptional('pg', 'The pgsql connection', () => import('pg'))
          return new pg.Pool({
            connectionString: config.url,
            host: config.host,
            port: config.port === undefined ? undefined : Number(config.port),
            database: config.database,
            user: config.username,
            password: config.password,
            max: config.pool?.max ?? 10,
            types: {
              // Dates stay strings (casts parse them as UTC); bigint ids become numbers when they fit.
              getTypeParser: ((oid: number, format?: 'text' | 'binary') => {
                if (oid === PG_INT8) return (value: string) => (Number.isSafeInteger(Number(value)) ? Number(value) : value)
                if (oid === PG_DATE || oid === PG_TIMESTAMP || oid === PG_TIMESTAMPTZ) return (value: string) => value
                return pg.types.getTypeParser(oid, format)
              }) as typeof pg.types.getTypeParser,
            },
          })
        },
        onCreateConnection: async (connection) => {
          if (config.search_path) {
            await connection.executeQuery(CompiledQuery.raw(`set search_path to ${config.search_path}`))
          }
        },
      })
    case 'mysql':
      return new MysqlDialect({
        pool: async () => {
          const { createPool } = await importOptional('mysql2', 'The mysql connection', () => import('mysql2'))
          type PoolOptions = Parameters<typeof createPool>[0] & object
          return createPool(mysqlPoolOptions(config) as PoolOptions)
        },
      })
    default:
      throw new DatabaseConfigError(`Unsupported driver [${String((config as { driver: unknown }).driver)}].`)
  }
}
