import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadConfiguration, loadEnvironment, Repository } from '@orieljs/config'
import { afterEach, expect, test } from 'vitest'

const fixture = join(import.meta.dirname, '../fixtures/app')
const dirs: string[] = []
const touched = ['APP_NAME', 'APP_ENV', 'APP_DEBUG', 'APP_KEY', 'DB_CONNECTION']
afterEach(() => {
  for (const k of touched) delete process.env[k]
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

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
  const dir = mkdtempSync(join(tmpdir(), 'oriel-'))
  dirs.push(dir)
  expect(loadEnvironment(dir)).toBeUndefined()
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

test('each load returns its own copy, so config.set() in one app does not leak into another', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'oriel-config-'))
  try {
    mkdirSync(join(dir, 'config'))
    writeFileSync(join(dir, 'config', 'app.mjs'), 'export default { name: "A", nested: { list: [1] } }\n')
    const first = new Repository(await loadConfiguration(join(dir, 'config')))
    first.set('app.name', 'Changed')
    ;(first.get('app.nested.list') as number[]).push(2)
    const second = new Repository(await loadConfiguration(join(dir, 'config')))
    expect(second.get('app.name')).toBe('A')
    expect(second.get('app.nested.list')).toEqual([1])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
