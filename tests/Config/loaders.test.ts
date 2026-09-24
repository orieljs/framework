import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadConfiguration, loadEnvironment } from '@orieljs/config'
import { afterEach, expect, test } from 'vitest'

const fixture = join(import.meta.dirname, '../fixtures/app')
const touched = ['APP_NAME', 'APP_ENV', 'APP_DEBUG', 'APP_KEY', 'DB_CONNECTION']
afterEach(() => { for (const k of touched) delete process.env[k] })

test('loads .env: keeps # inside quotes, strips trailing comments, keeps empty values', () => {
  expect(loadEnvironment(fixture)).toBe(join(fixture, '.env'))
  expect(process.env.APP_NAME).toBe('Oriel Fixture #1')
  expect(process.env.DB_CONNECTION).toBe('sqlite')
  expect(process.env.APP_KEY).toBe('')
})

test('never overrides variables that are already set', () => {
  process.env.APP_NAME = 'From Shell'
  loadEnvironment(fixture)
  expect(process.env.APP_NAME).toBe('From Shell')
})

test('APP_ENV selects .env.<env> instead of .env', () => {
  process.env.APP_ENV = 'staging'
  expect(loadEnvironment(fixture)).toBe(join(fixture, '.env.staging'))
  expect(process.env.APP_NAME).toBe('Oriel Staging')
  expect(process.env.DB_CONNECTION).toBeUndefined()
})

test('a missing .env is not an error', () => {
  expect(loadEnvironment(mkdtempSync(join(tmpdir(), 'oriel-')))).toBeUndefined()
})

test('loads every config file keyed by file name, evaluated after env', async () => {
  loadEnvironment(fixture)
  const config = await loadConfiguration(join(fixture, 'config'))
  expect(Object.keys(config)).toEqual(['app', 'database'])
  expect(config.app).toEqual({ name: 'Oriel Fixture #1', env: 'testing', debug: true, key: '' })
})

test('a missing config directory yields an empty config', async () => {
  expect(await loadConfiguration(join(tmpdir(), 'oriel-does-not-exist'))).toEqual({})
})
