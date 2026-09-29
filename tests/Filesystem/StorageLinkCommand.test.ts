import { existsSync, lstatSync, mkdirSync, mkdtempSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Application, CommandContext } from '@orieljs/contracts'
import { STORAGE_LINK_SIGNATURE, storageLinkHandler } from '@orieljs/filesystem'
import { afterEach, beforeEach, expect, test } from 'vitest'

let base: string

const fakeApp = (): Application =>
  ({
    publicPath: (path = '') => join(base, 'public', path),
    storagePath: (path = '') => join(base, 'storage', path),
  }) as unknown as Application

/**
 * A full `CommandContext` for driving the closure-command handler directly (it's typed `this: CommandContext`,
 * matching `ConsoleKernel.command()` exactly, so there's nothing narrower to fake here). Every method has a
 * harmless default; tests override only the ones they exercise (`option`, `info`, `error`).
 */
function fakeContext(overrides: Partial<CommandContext> = {}): CommandContext {
  return {
    signature: STORAGE_LINK_SIGNATURE,
    description: '',
    handle: () => 0,
    argument: () => undefined,
    arguments: () => ({}),
    option: () => undefined,
    options: () => ({}),
    info: () => {},
    line: () => {},
    comment: () => {},
    warn: () => {},
    error: () => {},
    newLine: () => {},
    table: () => {},
    ask: async () => '',
    secret: async () => '',
    confirm: async () => true,
    choice: async () => '',
    ...overrides,
  }
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'oriel-storage-link-'))
  mkdirSync(join(base, 'storage', 'app', 'public'), { recursive: true })
})

afterEach(() => {
  rmSync(base, { recursive: true, force: true })
})

test('creates the symlink from public/storage to storage/app/public', async () => {
  const logs: string[] = []
  const code = await storageLinkHandler(fakeApp()).call(fakeContext({ info: (message) => logs.push(message) }))
  expect(code).toBe(0)
  const link = join(base, 'public', 'storage')
  expect(lstatSync(link).isSymbolicLink()).toBe(true)
  expect(readlinkSync(link)).toBe(join(base, 'storage', 'app', 'public'))
  expect(logs[0]).toMatch(/has been connected/)
})

test('--relative creates a relative symlink', async () => {
  const code = await storageLinkHandler(fakeApp()).call(fakeContext({ option: (name) => (name === 'relative' ? true : undefined) }))
  expect(code).toBe(0)
  const link = join(base, 'public', 'storage')
  expect(readlinkSync(link)).toBe(join('..', 'storage', 'app', 'public'))
})

test('running twice without --force leaves the existing link alone and reports it', async () => {
  const logs: string[] = []
  const context = fakeContext({ info: (message) => logs.push(message) })
  await storageLinkHandler(fakeApp()).call(context)
  logs.length = 0
  const code = await storageLinkHandler(fakeApp()).call(context)
  expect(code).toBe(0)
  expect(logs[0]).toMatch(/already exists/)
})

test('--force replaces an existing symlink', async () => {
  const link = join(base, 'public', 'storage')
  mkdirSync(join(base, 'public'), { recursive: true })
  mkdirSync(join(base, 'storage', 'old-target'), { recursive: true })
  symlinkSync(join(base, 'storage', 'old-target'), link, 'dir')

  const code = await storageLinkHandler(fakeApp()).call(fakeContext({ option: (name) => (name === 'force' ? true : undefined) }))
  expect(code).toBe(0)
  expect(readlinkSync(link)).toBe(join(base, 'storage', 'app', 'public'))
})

test('refuses to replace a real file or directory that is not a symlink', async () => {
  const link = join(base, 'public', 'storage')
  mkdirSync(join(base, 'public'), { recursive: true })
  writeFileSync(link, 'not a symlink')

  const errors: string[] = []
  const code = await storageLinkHandler(fakeApp()).call(
    fakeContext({ option: (name) => (name === 'force' ? true : undefined), error: (m) => errors.push(m) }),
  )
  expect(code).toBe(1)
  expect(errors[0]).toMatch(/not a symlink/)
  expect(existsSync(link)).toBe(true)
})
