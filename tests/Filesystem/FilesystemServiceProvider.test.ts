import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConfigRepository, ConsoleKernel, FilesystemManager as FilesystemManagerToken, type ClosureCommand } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { Repository } from '@orieljs/config'
import { FilesystemManager, FilesystemServiceProvider, Storage } from '@orieljs/filesystem'
import { Application } from '@orieljs/foundation'
import { afterEach, beforeEach, expect, test } from 'vitest'

let base: string

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'oriel-fs-provider-'))
})

afterEach(() => {
  rmSync(base, { recursive: true, force: true })
  Container.setInstance(undefined)
})

async function boot(kernel?: ConsoleKernel) {
  const app = new Application(base)
  app.instance(ConfigRepository, new Repository({}))
  if (kernel !== undefined) app.instance(ConsoleKernel, kernel)
  await app.register(FilesystemServiceProvider)
  await app.boot()
  return app
}

test('registers a FilesystemManager singleton and merges filesystems.* defaults', async () => {
  const app = await boot()
  const manager = app.make(FilesystemManagerToken)
  expect(manager).toBeInstanceOf(FilesystemManager)
  expect(app.make(FilesystemManagerToken)).toBe(manager) // singleton

  const config = app.make(ConfigRepository)
  expect(config.get('filesystems.default')).toBe('local')
  expect(config.get('filesystems.disks.local.driver')).toBe('local')
  expect(config.get('filesystems.disks.local.root')).toBe(app.storagePath('app/private'))
  expect(config.get('filesystems.disks.public.root')).toBe(app.storagePath('app/public'))
  expect(config.get('filesystems.disks.public.visibility')).toBe('public')
  expect(config.get('filesystems.disks.s3.driver')).toBe('s3')
})

test('app-provided config wins over the package defaults (mergeConfigFrom, shallow)', async () => {
  const app = new Application(base)
  app.instance(ConfigRepository, new Repository({ filesystems: { default: 's3' } }))
  await app.register(FilesystemServiceProvider)

  const config = app.make(ConfigRepository)
  expect(config.get('filesystems.default')).toBe('s3')
  expect(config.get('filesystems.disks.local.driver')).toBe('local') // package default still filled in
})

test('the manager actually stores files, resolved through a real Application', async () => {
  const app = await boot()
  Container.setInstance(app)

  await Storage.put('greeting.txt', 'hi')
  expect(await Storage.get('greeting.txt')).toBe('hi')
})

test('boot() registers storage:link when a ConsoleKernel is bound, with a real description, and is a no-op otherwise', async () => {
  const signatures: string[] = []
  const descriptions: string[] = []
  const kernel = {
    command(signature: string) {
      signatures.push(signature)
      const closureCommand: ClosureCommand = {
        signature,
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
        purpose(description) {
          descriptions.push(description)
          return this
        },
      }
      return closureCommand
    },
  } as unknown as ConsoleKernel
  await boot(kernel)
  expect(signatures).toEqual([expect.stringMatching(/^storage:link \{--relative/)])
  expect(descriptions).toEqual(['Create the symbolic links configured for the application'])
  await expect(boot()).resolves.toBeInstanceOf(Application)
})
