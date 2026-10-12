import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConfigRepository } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { createDailyChannel, createSingleChannel, createStderrChannel, LogManager } from '@orieljs/log'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { MemoryConfig } from './support/MemoryConfig'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oriel-log-flush-'))
})
afterEach(() => {
  vi.restoreAllMocks()
  rmSync(dir, { recursive: true, force: true })
})

const messages = (file: string): string[] =>
  readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((line) => (JSON.parse(line) as { msg: string }).msg)

describe('flush() on a channel', () => {
  test('a single channel: the lines are in the file once flush() resolves, even before the file had opened', async () => {
    const path = join(dir, 'oriel.log')
    const channel = createSingleChannel(path, 'debug')
    channel.info('first')
    channel.info('second')
    await channel.flush()
    expect(messages(path)).toEqual(['first', 'second'])
  })

  test('a daily channel: the lines are in the dated file once flush() resolves', async () => {
    const channel = createDailyChannel(join(dir, 'oriel.log'), 14, 'debug')
    channel.warning('rotated')
    await channel.flush()
    const [file] = readdirSync(dir)
    expect(messages(join(dir, file!))).toEqual(['rotated'])
  })

  test('the stderr channel flushes without closing stderr', async () => {
    const channel = createStderrChannel('debug')
    await channel.flush()
    expect(() => process.stderr.write('')).not.toThrow()
  })

  test('a file that cannot be opened: flush() still resolves, after the failure is reported', async () => {
    writeFileSync(join(dir, 'not-a-dir'), '')
    const path = join(dir, 'not-a-dir', 'oriel.log')
    const reported: string[] = []
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
      reported.push(String(chunk))
      return true
    })
    const channel = createSingleChannel(path, 'debug')
    channel.error('nowhere to go')
    await channel.flush()
    expect(reported.some((line) => line.startsWith(`Unable to write log file ${path}`))).toBe(true)
  })

  test('calling flush() twice is safe, and an entry logged after it is dropped rather than thrown', async () => {
    const path = join(dir, 'oriel.log')
    const channel = createSingleChannel(path, 'debug')
    channel.info('kept')
    await channel.flush()
    await channel.flush()
    expect(() => channel.info('too late')).not.toThrow()
    expect(messages(path)).toEqual(['kept'])
  })
})

describe('LogManager.flush()', () => {
  test('flushes every channel it resolved, and the next entry opens the file again', async () => {
    const path = join(dir, 'oriel.log')
    const container = new Container()
    container.instance(
      ConfigRepository,
      new MemoryConfig({
        logging: {
          default: 'stack',
          channels: { stack: { driver: 'stack', channels: ['single'] }, single: { driver: 'single', path }, null: { driver: 'null' } },
        },
      }),
    )
    const manager = new LogManager(container)
    manager.info('before')
    manager.channel('null').info('discarded')
    await manager.flush()
    expect(messages(path)).toEqual(['before'])

    manager.info('after')
    await manager.flush()
    expect(messages(path)).toEqual(['before', 'after'])
  })

  test('with no channel resolved there is nothing to do', async () => {
    const container = new Container()
    container.instance(ConfigRepository, new MemoryConfig({ logging: { default: 'single', channels: { single: { driver: 'single', path: join(dir, 'oriel.log') } } } }))
    await new LogManager(container).flush()
    expect(existsSync(join(dir, 'oriel.log'))).toBe(false)
  })
})
