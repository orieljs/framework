import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConfigRepository, LogManager as LogManagerToken } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { Application } from '@orieljs/foundation'
import { Log, LogManager, LogServiceProvider } from '@orieljs/log'
import { afterEach, beforeEach, expect, test } from 'vitest'

let base: string

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'oriel-log-provider-'))
})

afterEach(async () => {
  Container.setInstance(undefined)
  // A file channel opens its destination asynchronously; let that settle so storage/logs isn't recreated after
  // it's removed.
  await new Promise((resolve) => setTimeout(resolve, 100))
  rmSync(base, { recursive: true, force: true })
})

async function boot() {
  const app = new Application(base)
  app.instance(ConfigRepository, new Repository({}))
  await app.register(LogServiceProvider)
  await app.boot()
  return app
}

test('registers a LogManager singleton and merges logging.* defaults', async () => {
  const app = await boot()
  const manager = app.make(LogManagerToken)
  expect(manager).toBeInstanceOf(LogManager)
  expect(app.make(LogManagerToken)).toBe(manager) // singleton

  const config = app.make(ConfigRepository)
  expect(config.get('logging.default')).toBe('stack')
  expect(config.get('logging.channels.stack.channels')).toEqual(['single'])
  expect(config.get('logging.channels.single.path')).toBe(app.storagePath('logs/oriel.log'))
  expect(config.get('logging.channels.single.level')).toBe('debug')
  expect(config.get('logging.channels.daily.days')).toBe(14)
  expect(config.get('logging.channels.stderr.driver')).toBe('stderr')
  expect(config.get('logging.channels.null.driver')).toBe('null')
})

test('app-provided config wins over the package defaults (mergeConfigFrom, shallow)', async () => {
  const app = new Application(base)
  app.instance(ConfigRepository, new Repository({ logging: { default: 'stderr' } }))
  await app.register(LogServiceProvider)

  const config = app.make(ConfigRepository)
  expect(config.get('logging.default')).toBe('stderr')
  expect(config.get('logging.channels.single.driver')).toBe('single') // package default still filled in
})

test('the manager actually writes logs, resolved through a real Application', async () => {
  const app = await boot()
  Container.setInstance(app)

  Log.info('hello from a real app')
  await new Promise((resolve) => setTimeout(resolve, 50))
  const path = app.storagePath('logs/oriel.log')
  expect(existsSync(path)).toBe(true)
  expect(readFileSync(path, 'utf8')).toContain('hello from a real app')
})
