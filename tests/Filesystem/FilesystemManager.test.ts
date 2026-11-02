import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConfigRepository, type Filesystem } from '@orieljs/contracts'
import { Container } from '@orieljs/container'
import { FilesystemManager, LocalFilesystem, UnknownDiskError, UnknownFilesystemDriverError, VercelBlobFilesystem } from '@orieljs/filesystem'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { MemoryConfig } from './support/MemoryConfig'

let root: string
let container: Container

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'oriel-fs-manager-'))
  container = new Container()
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const config = (extraDisks: Record<string, unknown> = {}) =>
  new MemoryConfig({
    filesystems: {
      default: 'local',
      disks: { local: { driver: 'local', root }, ...extraDisks },
    },
  })

describe('disk()', () => {
  test('resolves the default disk from config, and caches the instance per name', () => {
    container.instance(ConfigRepository, config())
    const manager = new FilesystemManager(container)
    expect(manager.disk()).toBe(manager.disk('local'))
    expect(manager.disk()).toBeInstanceOf(LocalFilesystem)
  })

  test('an unconfigured disk name throws UnknownDiskError', () => {
    container.instance(ConfigRepository, config())
    const manager = new FilesystemManager(container)
    expect(() => manager.disk('nope')).toThrow(UnknownDiskError)
  })

  test('a configured disk with an unregistered driver throws UnknownFilesystemDriverError', () => {
    container.instance(ConfigRepository, config({ weird: { driver: 'dropbox' } }))
    const manager = new FilesystemManager(container)
    expect(() => manager.disk('weird')).toThrow(UnknownFilesystemDriverError)
  })
})

describe('extend()', () => {
  test('registers a custom driver factory, built lazily on first use', () => {
    container.instance(ConfigRepository, config({ memory: { driver: 'memory' } }))
    const manager = new FilesystemManager(container)
    let built = 0
    const fake: Filesystem = {
      exists: async () => true,
      missing: async () => false,
      get: async () => 'x',
      getBytes: async () => new Uint8Array(),
      readStream: async () => new ReadableStream(),
      put: async () => true,
      putFile: async () => 'x',
      putFileAs: async () => 'x',
      delete: async () => true,
      copy: async () => true,
      move: async () => true,
      size: async () => 0,
      lastModified: async () => new Date(),
      mimeType: async () => undefined,
      url: () => 'x',
      temporaryUrl: async () => 'x',
      files: async () => [],
      directories: async () => [],
      makeDirectory: async () => true,
      deleteDirectory: async () => true,
      path: () => 'x',
    }
    manager.extend('memory', () => {
      built++
      return fake
    })
    expect(built).toBe(0)
    expect(manager.disk('memory')).toBe(fake)
    expect(built).toBe(1)
  })
})

describe('FilesystemManager delegates Filesystem to the default disk', () => {
  test('put/get/delete go through disk()', async () => {
    container.instance(ConfigRepository, config())
    const manager = new FilesystemManager(container)
    await manager.put('a.txt', 'hi')
    expect(await manager.get('a.txt')).toBe('hi')
    expect(await manager.delete('a.txt')).toBe(true)
  })
})

describe('vercel-blob driver', () => {
  test('the vercel-blob driver builds a VercelBlobFilesystem from the disk config', () => {
    container.instance(ConfigRepository, config({ blob: { driver: 'vercel-blob', token: 'vercel_blob_rw_AbC123_secret', root: 'preview' } }))
    const disk = new FilesystemManager(container).disk('blob')
    expect(disk).toBeInstanceOf(VercelBlobFilesystem)
    expect(disk.url('a.png')).toBe('https://abc123.public.blob.vercel-storage.com/preview/a.png')
  })

  test('a vercel-blob disk without a token reads BLOB_READ_WRITE_TOKEN', () => {
    const before = process.env.BLOB_READ_WRITE_TOKEN
    process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_Env456_secret'
    try {
      container.instance(ConfigRepository, config({ blob: { driver: 'vercel-blob' } }))
      expect(new FilesystemManager(container).disk('blob').url('a.png')).toBe('https://env456.public.blob.vercel-storage.com/a.png')
    } finally {
      if (before === undefined) delete process.env.BLOB_READ_WRITE_TOKEN
      else process.env.BLOB_READ_WRITE_TOKEN = before
    }
  })
})

describe('s3 driver', () => {
  test('is built lazily, and only when the s3 disk is actually requested', () => {
    container.instance(ConfigRepository, config({ s3: { driver: 's3', bucket: 'my-bucket', region: 'us-east-1' } }))
    const manager = new FilesystemManager(container)
    // Constructing the manager and resolving an unrelated disk must never touch the s3 driver.
    expect(manager.disk('local')).toBeInstanceOf(LocalFilesystem)
    expect(manager.disk('s3').path).toBeDefined()
  })

  test('url() is the address the SDK itself signs: same host, region and key encoding as temporaryUrl()', async () => {
    const credentials = { key: 'AKIDEXAMPLE', secret: 'secret' }
    container.instance(
      ConfigRepository,
      config({
        london: { driver: 's3', bucket: 'my-bucket', region: 'eu-west-2', ...credentials },
        local9000: { driver: 's3', bucket: 'my-bucket', endpoint: 'http://localhost:9000', usePathStyleEndpoint: true, ...credentials },
        fallback: { driver: 's3', bucket: 'my-bucket', ...credentials },
      }),
    )
    const manager = new FilesystemManager(container)
    const keys = ["photos/summer 2026/a b#c+d%é?x=1~(1)it's*!.jpg", '/a.txt']
    for (const name of ['london', 'local9000', 'fallback']) {
      const disk = manager.disk(name)
      for (const key of keys) {
        const signed = await disk.temporaryUrl(key, new Date(Date.now() + 60_000))
        expect(disk.url(key)).toBe(signed.split('?')[0])
      }
    }
  })

  test('temporaryUrl() produces a real presigned URL for the s3 disk, without any network call', async () => {
    container.instance(
      ConfigRepository,
      config({
        signed: {
          driver: 's3',
          bucket: 'my-bucket',
          region: 'us-east-1',
          key: 'AKIDEXAMPLE',
          secret: 'secret',
        },
      }),
    )
    const manager = new FilesystemManager(container)
    const disk = manager.disk('signed')
    const url = await disk.temporaryUrl('a/b.txt', new Date(Date.now() + 5 * 60_000))
    expect(url).toContain('my-bucket')
    expect(url).toContain('a/b.txt')
    expect(url).toContain('X-Amz-Signature=')
    expect(url).toContain('X-Amz-Expires=')
  })
})
