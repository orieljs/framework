import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConfigRepository, FilesystemManager as FilesystemManagerToken } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { FilesystemManager, Storage } from '@orieljs/filesystem'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { MemoryConfig } from './support/MemoryConfig'

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'oriel-fs-facade-'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  Container.setInstance(undefined)
})

function boot() {
  const container = new Container()
  container.instance(ConfigRepository, new MemoryConfig({ filesystems: { default: 'local', disks: { local: { driver: 'local', root } } } }))
  container.instance(FilesystemManagerToken, new FilesystemManager(container))
  Container.setInstance(container)
  return container
}

test('the Storage facade proxies to the resolved FilesystemManager', async () => {
  boot()
  await Storage.put('a.txt', 'hello')
  expect(await Storage.get('a.txt')).toBe('hello')
})

test('Storage.disk(name) returns a specific disk', async () => {
  boot()
  const disk = Storage.disk('local')
  await disk.put('b.txt', 'via disk()')
  expect(await Storage.get('b.txt')).toBe('via disk()')
})
