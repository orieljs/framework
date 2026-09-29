import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createDailyChannel, createSingleChannel, createStderrChannel, PinoLogger } from '@orieljs/log'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

let dir: string

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'oriel-log-channels-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

const waitFor = async (check: () => boolean, timeoutMs = 2000) => {
  const start = Date.now()
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor() timed out')
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

test('createSingleChannel() writes JSON lines to the given file', async () => {
  const path = join(dir, 'oriel.log')
  const channel = createSingleChannel(path, 'debug')
  expect(channel).toBeInstanceOf(PinoLogger)
  channel.info('hello single channel')

  await waitFor(() => existsSync(path) && readFileSync(path, 'utf8').length > 0)
  const line = JSON.parse(readFileSync(path, 'utf8').trim().split('\n')[0]!) as { msg: string; rfc5424Level: string }
  expect(line.msg).toBe('hello single channel')
  expect(line.rfc5424Level).toBe('info')
})

test('createSingleChannel() writes debug entries when the channel level is debug', async () => {
  const path = join(dir, 'oriel.log')
  const channel = createSingleChannel(path, 'debug')
  channel.debug('hello debug entry')

  await waitFor(() => existsSync(path) && readFileSync(path, 'utf8').includes('hello debug entry'))
  const line = JSON.parse(readFileSync(path, 'utf8').trim().split('\n')[0]!) as { msg: string; rfc5424Level: string }
  expect(line.msg).toBe('hello debug entry')
  expect(line.rfc5424Level).toBe('debug')
})

test('createDailyChannel() writes debug entries when the channel level is debug', async () => {
  const path = join(dir, 'oriel.log')
  const now = new Date(2026, 0, 15, 12, 0, 0)
  const channel = createDailyChannel(path, 14, 'debug', () => now)
  channel.debug('hello daily debug entry')

  const dated = join(dir, 'oriel-2026-01-15.log')
  await waitFor(() => existsSync(dated) && readFileSync(dated, 'utf8').includes('hello daily debug entry'))
  const line = JSON.parse(readFileSync(dated, 'utf8').trim().split('\n')[0]!) as { rfc5424Level: string }
  expect(line.rfc5424Level).toBe('debug')
})

test('createDailyChannel() writes into a dated file', async () => {
  const path = join(dir, 'oriel.log')
  const now = new Date()
  const today = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
  const channel = createDailyChannel(path, 14, 'debug', () => now)
  channel.warning('hello daily channel')

  const dated = join(dir, `oriel-${today}.log`)
  await waitFor(() => existsSync(dated) && readFileSync(dated, 'utf8').length > 0)
  const line = JSON.parse(readFileSync(dated, 'utf8').trim().split('\n')[0]!) as { msg: string; rfc5424Level: string }
  expect(line.msg).toBe('hello daily channel')
  expect(line.rfc5424Level).toBe('warning')
})

test('createSingleChannel() reports an unwritable path on stderr instead of crashing', async () => {
  // The log file's parent is a regular file, so opening the destination fails (ENOTDIR / EEXIST).
  writeFileSync(join(dir, 'not-a-dir'), '')
  const path = join(dir, 'not-a-dir', 'oriel.log')

  const stderrLines: string[] = []
  const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation((chunk: unknown) => {
    stderrLines.push(String(chunk))
    return true
  })
  try {
    const channel = createSingleChannel(path, 'debug')
    channel.error('nowhere to go')
    await waitFor(() => stderrLines.some((line) => line.includes('Unable to write log file') && line.includes(path)))
  } finally {
    stderrSpy.mockRestore()
  }
})

test('createStderrChannel() returns a working PinoLogger that never throws', () => {
  // pino.destination(2) writes straight to the stderr file descriptor (bypassing process.stderr.write), so this
  // only checks it constructs and logs without error; channels.test.ts's file-based tests cover the payload shape.
  const channel = createStderrChannel('debug')
  expect(channel).toBeInstanceOf(PinoLogger)
  expect(() => channel.error('hello stderr channel')).not.toThrow()
})
