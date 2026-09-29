import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConfigRepository } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { InvalidLogLevelError, LogChannelCycleError, LogManager, NullLogger, StackLogger, UnknownLogChannelError, UnknownLogDriverError } from '@orieljs/log'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { MemoryConfig } from './support/MemoryConfig'

let dir: string
let container: Container

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oriel-log-manager-'))
  container = new Container()
  Container.setInstance(new Container())
})

afterEach(async () => {
  Container.setInstance(undefined)
  // A file channel opens its destination asynchronously; let that settle so the directory isn't recreated after
  // it's removed.
  await new Promise((resolve) => setTimeout(resolve, 100))
  rmSync(dir, { recursive: true, force: true })
})

const config = (extraChannels: Record<string, unknown> = {}) =>
  new MemoryConfig({
    logging: {
      default: 'single',
      channels: { single: { driver: 'single', path: join(dir, 'oriel.log') }, null: { driver: 'null' }, ...extraChannels },
    },
  })

describe('channel()', () => {
  test('resolves the default channel from config, and caches the instance per name', () => {
    container.instance(ConfigRepository, config())
    const manager = new LogManager(container)
    expect(manager.channel()).toBe(manager.channel('single'))
  })

  test('an unconfigured channel name throws UnknownLogChannelError', () => {
    container.instance(ConfigRepository, config())
    const manager = new LogManager(container)
    expect(() => manager.channel('nope')).toThrow(UnknownLogChannelError)
  })

  test('a configured channel with an unregistered driver throws UnknownLogDriverError', () => {
    container.instance(ConfigRepository, config({ weird: { driver: 'carrier-pigeon' } }))
    const manager = new LogManager(container)
    expect(() => manager.channel('weird')).toThrow(UnknownLogDriverError)
  })

  test('a channel configured with an unknown level (e.g. LOG_LEVEL=warn) throws InvalidLogLevelError', () => {
    container.instance(
      ConfigRepository,
      config({
        loud: { driver: 'single', path: join(dir, 'loud.log'), level: 'warn' },
        daily: { driver: 'daily', path: join(dir, 'daily.log'), level: 'verbose' },
        err: { driver: 'stderr', level: 'WARNING' },
      }),
    )
    const manager = new LogManager(container)
    expect(() => manager.channel('loud')).toThrow(InvalidLogLevelError)
    expect(() => manager.channel('daily')).toThrow(InvalidLogLevelError)
    expect(() => manager.channel('err')).toThrow('Invalid log level [WARNING].')
    expect(existsSync(join(dir, 'loud.log'))).toBe(false)
  })

  test('the null driver builds a NullLogger', () => {
    container.instance(ConfigRepository, config())
    const manager = new LogManager(container)
    expect(manager.channel('null')).toBeInstanceOf(NullLogger)
  })
})

describe('stack()', () => {
  test('builds a StackLogger out of named channels, each resolved through channel()', () => {
    container.instance(ConfigRepository, config({ stack: { driver: 'stack', channels: ['single', 'null'] } }))
    const manager = new LogManager(container)
    expect(manager.stack(['single', 'null'])).toBeInstanceOf(StackLogger)
    expect(manager.channel('stack')).toBeInstanceOf(StackLogger)
  })

  test('LOG_STACK-style config: the default channel can itself be a stack', async () => {
    container.instance(
      ConfigRepository,
      new MemoryConfig({
        logging: {
          default: 'stack',
          channels: {
            stack: { driver: 'stack', channels: ['single'] },
            single: { driver: 'single', path: join(dir, 'oriel.log') },
          },
        },
      }),
    )
    const manager = new LogManager(container)
    manager.info('through the default stack')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(existsSync(join(dir, 'oriel.log'))).toBe(true)
    expect(readFileSync(join(dir, 'oriel.log'), 'utf8')).toContain('through the default stack')
  })

  test('a stack that includes itself throws LogChannelCycleError instead of recursing forever', () => {
    container.instance(ConfigRepository, config({ stack: { driver: 'stack', channels: ['stack'] } }))
    const manager = new LogManager(container)
    expect(() => manager.channel('stack')).toThrow(LogChannelCycleError)
  })

  test('a two-channel cycle throws LogChannelCycleError instead of recursing forever', () => {
    container.instance(
      ConfigRepository,
      config({
        a: { driver: 'stack', channels: ['b'] },
        b: { driver: 'stack', channels: ['a'] },
      }),
    )
    const manager = new LogManager(container)
    expect(() => manager.channel('a')).toThrow(LogChannelCycleError)
  })
})

describe('LogManager delegates Logger to the default channel', () => {
  test('info/error/withContext go through channel()', async () => {
    container.instance(ConfigRepository, config())
    const manager = new LogManager(container)
    manager.withContext({ requestId: 'r1' })
    manager.error('db down')
    await new Promise((resolve) => setTimeout(resolve, 50))
    const line = JSON.parse(readFileSync(join(dir, 'oriel.log'), 'utf8').trim()) as { requestId: string; msg: string }
    expect(line.requestId).toBe('r1')
    expect(line.msg).toBe('db down')
  })
})
