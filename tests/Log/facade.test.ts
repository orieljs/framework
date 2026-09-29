import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConfigRepository, LogManager as LogManagerToken } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { LogManager, Log, logger } from '@orieljs/log'
import { afterEach, expect, test } from 'vitest'
import { MemoryConfig } from './support/MemoryConfig'

afterEach(() => Container.setInstance(undefined))

function boot() {
  const container = new Container()
  container.instance(ConfigRepository, new MemoryConfig({ logging: { default: 'null', channels: { null: { driver: 'null' } } } }))
  container.instance(LogManagerToken, new LogManager(container))
  Container.setInstance(container)
  return container
}

test('the Log facade proxies to the resolved LogManager', () => {
  boot()
  expect(() => Log.info('via facade')).not.toThrow()
  expect(Log.channel('null')).toBeDefined()
})

test('logger() with no args returns the manager', () => {
  boot()
  expect(logger()).toBeInstanceOf(LogManager)
})

test("logger('message') logs at debug on the default channel", async () => {
  const dir = mkdtempSync(join(tmpdir(), 'oriel-log-facade-'))
  try {
    const path = join(dir, 'oriel.log')
    const container = new Container()
    container.instance(
      ConfigRepository,
      new MemoryConfig({ logging: { default: 'single', channels: { single: { driver: 'single', path, level: 'debug' } } } }),
    )
    container.instance(LogManagerToken, new LogManager(container))
    Container.setInstance(container)

    logger('a message', { extra: 1 })

    const start = Date.now()
    while (!(existsSync(path) && readFileSync(path, 'utf8').includes('a message'))) {
      if (Date.now() - start > 2000) throw new Error('the entry never reached the log file')
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    const line = JSON.parse(readFileSync(path, 'utf8').trim()) as { msg: string; rfc5424Level: string; extra: number }
    expect(line).toMatchObject({ msg: 'a message', rfc5424Level: 'debug', extra: 1 })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
