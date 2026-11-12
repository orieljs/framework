import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { TESTING_ENVIRONMENT, testingConfig } from '@orieljs/testing'
import { afterEach, beforeEach, expect, test } from 'vitest'

let app: string
let lines: string[]
const log = (line: string) => void lines.push(line)
const config = (env: NodeJS.ProcessEnv = {}) => testingConfig(env, log, app)

beforeEach(() => {
  app = mkdtempSync(join(tmpdir(), 'oriel-testing-config-'))
  lines = []
})
afterEach(() => rmSync(app, { recursive: true, force: true }))

test('DB_URL and DB_CONNECTION never reach the tests', () => {
  const { env, fileParallelism } = config({ DB_URL: 'postgres://u:p@prod.example.com/app', DB_CONNECTION: 'pgsql' })

  expect(env.DB_CONNECTION).toBe('sqlite')
  expect(env.DB_DATABASE).toBe(':memory:')
  expect(env.DB_URL).toBe('')
  expect(fileParallelism).toBe(true)
  expect(lines).toEqual(['Tests run on SQLite, in memory. DB_CONNECTION and DB_URL are ignored in tests: set TEST_DATABASE_URL to use another database.'])
})

test('with nothing set, the tests run on SQLite in memory and say so', () => {
  const { env } = config()

  expect(env).toEqual({ ...TESTING_ENVIRONMENT })
  expect(lines).toEqual(['Tests run on SQLite, in memory.'])
})

test('DB_CONNECTION=sqlite and an empty DB_URL need no note', () => {
  config({ DB_CONNECTION: 'sqlite', DB_URL: '' })

  expect(lines).toEqual(['Tests run on SQLite, in memory.'])
})

test('TEST_DATABASE_URL runs the tests on that database, one file at a time', () => {
  const url = 'postgres://oriel:secret@127.0.0.1:5432/oriel_test'

  const { env, fileParallelism } = config({ TEST_DATABASE_URL: url, DB_CONNECTION: 'mysql', DB_URL: 'mysql://root@prod/app' })

  expect(env).toEqual({ ...TESTING_ENVIRONMENT, DB_CONNECTION: 'pgsql', DB_URL: url, DB_DATABASE: 'oriel_test' })
  expect(fileParallelism).toBe(false)
})

test.each([
  ['postgres://h/d', 'pgsql'],
  ['postgresql://h/d', 'pgsql'],
  ['mysql://h/d', 'mysql'],
  ['mariadb://h/d', 'mysql'],
])('%s runs on %s', (url, driver) => {
  expect(config({ TEST_DATABASE_URL: url }).env.DB_CONNECTION).toBe(driver)
})

test('the line names the database without its user or password', () => {
  config({ TEST_DATABASE_URL: 'postgres://oriel:s3cret@127.0.0.1:5432/oriel_test?sslmode=disable' })

  expect(lines).toEqual(['Tests run on pgsql at 127.0.0.1:5432/oriel_test (TEST_DATABASE_URL), one file at a time.'])
  expect(lines.join()).not.toContain('s3cret')
  expect(lines.join()).not.toContain('oriel:')
})

test('TEST_DATABASE_URL must be postgres or mysql and name a database', () => {
  expect(() => config({ TEST_DATABASE_URL: 'sqlite:///tmp/x.sqlite' })).toThrow('TEST_DATABASE_URL must be a postgres:// or mysql:// address.')
  expect(() => config({ TEST_DATABASE_URL: 'not a url' })).toThrow('TEST_DATABASE_URL must be a postgres:// or mysql:// address.')
  expect(() => config({ TEST_DATABASE_URL: 'postgres://127.0.0.1:5432/' })).toThrow('TEST_DATABASE_URL must name a database.')
})

test('TEST_DATABASE_URL equal to DB_URL is refused', () => {
  const url = 'postgres://u:p@prod.example.com:5432/app'

  expect(() => config({ TEST_DATABASE_URL: url, DB_URL: url })).toThrow("TEST_DATABASE_URL is the app's own database (DB_URL): the tests would wipe it.")
})

test('the same database under another user or with other options is refused too', () => {
  const own = 'postgres://app:p@prod.example.com:5432/app?sslmode=require'

  expect(() => config({ TEST_DATABASE_URL: 'postgresql://other:q@PROD.example.com:5432/app', DB_URL: own })).toThrow('the tests would wipe it')
})

test('the DB_URL in .env counts, as Node only loads that file once the tests have started', () => {
  writeFileSync(join(app, '.env'), 'APP_NAME=x\nDB_URL="postgres://u:p@prod.example.com/app"\n')

  expect(() => config({ TEST_DATABASE_URL: 'postgres://u:p@prod.example.com/app' })).toThrow('the tests would wipe it')
  expect(config({ TEST_DATABASE_URL: 'postgres://u:p@127.0.0.1/app_test' }).env.DB_DATABASE).toBe('app_test')
})

test('localhost, 127.0.0.1 and ::1 are the same database', () => {
  expect(() => config({ TEST_DATABASE_URL: 'postgres://u@127.0.0.1:5432/app', DB_URL: 'postgres://u@localhost/app' })).toThrow('the tests would wipe it')
  expect(() => config({ TEST_DATABASE_URL: 'mysql://u@[::1]/app', DB_URL: 'mysql://u@localhost:3306/app' })).toThrow('the tests would wipe it')
})

test("the app's DB_HOST, DB_PORT and DB_DATABASE count too", () => {
  const app = { DB_CONNECTION: 'pgsql', DB_HOST: '127.0.0.1', DB_PORT: '5432', DB_DATABASE: 'app' }

  expect(() => config({ ...app, TEST_DATABASE_URL: 'postgres://u@localhost/app' })).toThrow('the tests would wipe it')
  expect(config({ ...app, TEST_DATABASE_URL: 'postgres://u@localhost/app_test' }).env.DB_DATABASE).toBe('app_test')
})

test("those in .env count too, with the kit config's defaults for what isn't set", () => {
  writeFileSync(join(app, '.env'), 'DB_CONNECTION=mysql\nDB_DATABASE=shop\n')

  expect(() => config({ TEST_DATABASE_URL: 'mysql://root@127.0.0.1/shop' })).toThrow('the tests would wipe it')
  expect(() => config({ TEST_DATABASE_URL: 'mysql://root@127.0.0.1:3306/shop_test' })).not.toThrow()
})

test('.env is read as dotenv reads it, quotes and comments included', () => {
  writeFileSync(join(app, '.env'), 'DB_URL="postgres://u:p@prod.example.com/app" # production\n')

  expect(() => config({ TEST_DATABASE_URL: 'postgres://u@prod.example.com/app' })).toThrow('the tests would wipe it')
})

test('a SQLite app has no server database to protect', () => {
  writeFileSync(join(app, '.env'), 'DB_CONNECTION=sqlite\nDB_DATABASE=oriel\n')

  expect(config({ TEST_DATABASE_URL: 'postgres://u@127.0.0.1/oriel' }).env.DB_CONNECTION).toBe('pgsql')
})

test('TESTING_ENVIRONMENT blanks DB_URL', () => {
  expect(TESTING_ENVIRONMENT.DB_URL).toBe('')
})
