import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'dotenv'

/**
 * Laravel's phpunit.xml <env> block. Applied before every test's application is created; variables that are
 * already set (the shell, CI, vitest.config) win, like phpunit's non-forced <env>.
 */
export const TESTING_ENVIRONMENT: Readonly<Record<string, string>> = Object.freeze({
  APP_ENV: 'testing',
  BCRYPT_ROUNDS: '4',
  CACHE_STORE: 'array',
  DB_CONNECTION: 'sqlite',
  DB_DATABASE: ':memory:',
  DB_URL: '',
  MAIL_MAILER: 'array',
  QUEUE_CONNECTION: 'sync',
  SESSION_DRIVER: 'array',
})

const DRIVERS: Readonly<Record<string, { driver: string; port: string }>> = {
  'postgres:': { driver: 'pgsql', port: '5432' },
  'postgresql:': { driver: 'pgsql', port: '5432' },
  'mysql:': { driver: 'mysql', port: '3306' },
  'mariadb:': { driver: 'mysql', port: '3306' },
}

const DEFAULT_PORTS: Readonly<Record<string, string>> = { pgsql: '5432', mysql: '3306', mariadb: '3306' }
const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

/** Where a database is, to compare two: the loopback names are one host, and who connects and how don't matter. */
const placeOf = (host: string, port: string, database: string) =>
  `${LOOPBACK.has(host.toLowerCase()) ? 'localhost' : host.toLowerCase()}:${port}/${database}`

/** A server address's driver and database, where it points, and how to show it (without the user or password). */
function parseAddress(address: string): { driver: string; database: string; place: string; shown: string } | undefined {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return undefined
  }
  const known = DRIVERS[url.protocol]
  if (known === undefined) return undefined
  const database = decodeURIComponent(url.pathname.slice(1))
  const port = url.port || known.port
  return { driver: known.driver, database, place: placeOf(url.hostname, port, database), shown: `${url.hostname}:${port}/${database}` }
}

/** The app's .env, as dotenv reads it: on Node that file only loads once the tests have started, so it isn't in the environment yet. */
function dotEnv(cwd: string): Record<string, string> {
  const file = join(cwd, '.env')
  return existsSync(file) ? parse(readFileSync(file, 'utf8')) : {}
}

/** Where a connection's server database is, from its url or its host, port and database; undefined for SQLite. */
export function serverDatabase(connection: Record<string, unknown>): { driver: string; place: string; shown: string } | undefined {
  if (typeof connection.url === 'string' && connection.url !== '') return parseAddress(connection.url)
  const driver = String(connection.driver ?? '')
  const port = DEFAULT_PORTS[driver]
  if (port === undefined) return undefined
  const host = String(connection.host ?? '127.0.0.1')
  const at = String(connection.port ?? port)
  const database = String(connection.database ?? 'oriel')
  return { driver, place: placeOf(host, at, database), shown: `${host}:${at}/${database}` }
}

/** Where the app's own server database is, from DB_URL, or DB_CONNECTION, DB_HOST, DB_PORT and DB_DATABASE as config/database.ts reads them. */
export function ownDatabases(env: NodeJS.ProcessEnv, cwd: string): string[] {
  const file = dotEnv(cwd)
  const setting = (key: string) => (env[key] !== undefined && env[key] !== '' ? env[key] : file[key] !== '' ? file[key] : undefined)
  const places: string[] = []
  for (const url of [env.DB_URL, file.DB_URL]) {
    const place = url === undefined || url === '' ? undefined : parseAddress(url)?.place
    if (place !== undefined) places.push(place)
  }
  const port = DEFAULT_PORTS[setting('DB_CONNECTION') ?? '']
  if (port !== undefined) places.push(placeOf(setting('DB_HOST') ?? '127.0.0.1', setting('DB_PORT') ?? port, setting('DB_DATABASE') ?? 'oriel'))
  return places
}

/**
 * What a test run's vitest.config.ts spreads into `test`: the testing environment, and whether files run at the same time.
 * The tests run on SQLite in memory, or on TEST_DATABASE_URL's database, one file at a time, as they share it. DB_URL and
 * DB_CONNECTION never count: RefreshDatabase wipes the database it runs on, and Bun loads .env before the tests start, so
 * honouring them could wipe a production database. It prints which database the run is on.
 */
export function testingConfig(
  env: NodeJS.ProcessEnv = process.env,
  log: (line: string) => void = (line) => console.log(line),
  cwd: string = process.cwd(),
): { env: Record<string, string>; fileParallelism: boolean } {
  const address = env.TEST_DATABASE_URL
  if (address === undefined || address === '') {
    const ignored = (env.DB_CONNECTION !== undefined && env.DB_CONNECTION !== '' && env.DB_CONNECTION !== 'sqlite') || (env.DB_URL !== undefined && env.DB_URL !== '')
    log(`Tests run on SQLite, in memory.${ignored ? ' DB_CONNECTION and DB_URL are ignored in tests: set TEST_DATABASE_URL to use another database.' : ''}`)
    return { env: { ...TESTING_ENVIRONMENT }, fileParallelism: true }
  }
  const database = parseAddress(address)
  if (database === undefined) throw new Error('TEST_DATABASE_URL must be a postgres:// or mysql:// address.')
  if (database.database === '') throw new Error('TEST_DATABASE_URL must name a database.')
  if (ownDatabases(env, cwd).includes(database.place)) {
    throw new Error("TEST_DATABASE_URL is the app's own database (DB_URL): the tests would wipe it.")
  }
  log(`Tests run on ${database.driver} at ${database.shown} (TEST_DATABASE_URL), one file at a time.`)
  return {
    env: { ...TESTING_ENVIRONMENT, DB_CONNECTION: database.driver, DB_URL: address, DB_DATABASE: database.database },
    fileParallelism: false,
  }
}

export function applyEnvironment(values: Record<string, string>, env: NodeJS.ProcessEnv = process.env): void {
  for (const [key, value] of Object.entries(values)) env[key] ??= value
}

/** Copies plain objects and arrays; class instances, functions and other values are kept by reference. */
export function clonePlain<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item: unknown) => clonePlain(item)) as T
  if (typeof value === 'object' && value !== null) {
    const proto = Object.getPrototypeOf(value) as unknown
    if (proto !== Object.prototype && proto !== null) return value
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clonePlain(item)])) as T
  }
  return value
}
