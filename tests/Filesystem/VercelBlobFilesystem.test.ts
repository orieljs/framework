import type { UploadedFile } from '@orieljs/contracts'
import { blobStoreUrl, FileNotFoundError, UnsupportedOperationError, VercelBlobFilesystem } from '@orieljs/filesystem'
import { beforeEach, describe, expect, test } from 'vitest'
import { FakeBlobClient } from './support/FakeBlobClient'

const TOKEN = 'vercel_blob_rw_AbC123_secret'
let client: FakeBlobClient
let disk: VercelBlobFilesystem

beforeEach(() => {
  client = new FakeBlobClient()
  disk = new VercelBlobFilesystem(client, { token: TOKEN })
})

const file = (name: string, contents: string, type = 'image/png'): UploadedFile => {
  const blob = new Blob([contents], { type })
  return {
    clientName: name,
    mimeType: type,
    size: blob.size,
    extension: () => (name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : ''),
    clientExtension: () => (name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : ''),
    hashName: () => 'not-used',
    arrayBuffer: () => blob.arrayBuffer(),
    text: () => blob.text(),
    stream: () => blob.stream(),
    store: () => {
      throw new Error('not used')
    },
    storeAs: () => {
      throw new Error('not used')
    },
  } as unknown as UploadedFile
}

describe('VercelBlobFilesystem', () => {
  test('put then get, getBytes, readStream, exists, size, mimeType, lastModified', async () => {
    expect(await disk.exists('a/b.txt')).toBe(false)
    expect(await disk.put('a/b.txt', 'hi')).toBe(true)
    expect(await disk.get('a/b.txt')).toBe('hi')
    expect(await disk.getBytes('a/b.txt')).toEqual(new TextEncoder().encode('hi'))
    expect(await new Response(await disk.readStream('a/b.txt')).text()).toBe('hi')
    expect(await disk.exists('a/b.txt')).toBe(true)
    expect(await disk.missing('nope')).toBe(true)
    expect(await disk.size('a/b.txt')).toBe(2)
    expect(await disk.mimeType('a/b.txt')).toBe('text/plain')
    expect(await disk.lastModified('a/b.txt')).toBeInstanceOf(Date)
  })

  test('put overwrites', async () => {
    await disk.put('a.txt', 'one')
    await disk.put('a.txt', 'two')
    expect(await disk.get('a.txt')).toBe('two')
  })

  test('a missing blob is FileNotFoundError', async () => {
    await expect(disk.get('x.png')).rejects.toBeInstanceOf(FileNotFoundError)
    await expect(disk.get('x.png')).rejects.toThrow('x.png')
    await expect(disk.size('x.png')).rejects.toBeInstanceOf(FileNotFoundError)
  })

  test('putFile stores under a unique name and returns the path', async () => {
    const path = await disk.putFile('covers', file('c.png', 'png!'))
    expect(path).toMatch(/^covers\/[A-Za-z0-9]{40}\.png$/)
    expect(await disk.get(path)).toBe('png!')
    expect(await disk.putFileAs('covers', file('x.png', 'two'), 'c.png')).toBe('covers/c.png')
    expect(await disk.mimeType('covers/c.png')).toBe('image/png')
  })

  test('url() encodes each segment', () => {
    expect(disk.url('covers/my cover #1.png')).toBe('https://abc123.public.blob.vercel-storage.com/covers/my%20cover%20%231.png')
    const cdn = new VercelBlobFilesystem(client, { token: TOKEN, url: 'https://cdn.example/' })
    expect(cdn.url('covers/my cover #1.png')).toBe('https://cdn.example/covers/my%20cover%20%231.png')
  })

  test('blobStoreUrl', () => {
    expect(blobStoreUrl(TOKEN)).toBe('https://abc123.public.blob.vercel-storage.com')
    expect(blobStoreUrl(undefined)).toBeUndefined()
    expect(blobStoreUrl('nope')).toBeUndefined()
    expect(() => new VercelBlobFilesystem(client, {}).url('a.png')).toThrow(UnsupportedOperationError)
  })

  test('root prefixes every pathname and is stripped from listings', async () => {
    const preview = new VercelBlobFilesystem(client, { token: TOKEN, root: 'preview' })
    await preview.put('a.png', 'x')
    expect([...client.blobs.keys()]).toEqual(['preview/a.png'])
    expect(await preview.files()).toEqual(['a.png'])
    expect(await preview.get('a.png')).toBe('x')
    expect(preview.url('a.png')).toMatch(/\/preview\/a\.png$/)
  })

  test('files, directories, recursive', async () => {
    for (const path of ['a.txt', 'd/b.txt', 'd/e/c.txt']) await disk.put(path, path)
    expect(await disk.files()).toEqual(['a.txt'])
    expect(await disk.files('', true)).toEqual(['a.txt', 'd/b.txt', 'd/e/c.txt'])
    expect(await disk.files('d')).toEqual(['d/b.txt'])
    expect(await disk.directories()).toEqual(['d'])
    expect(await disk.directories('', true)).toEqual(['d', 'd/e'])
  })

  test('listings follow the cursor', async () => {
    for (let i = 0; i < 2500; i++) await disk.put(`many/${String(i).padStart(4, '0')}.txt`, '')
    expect(await disk.files('many')).toHaveLength(2500)
    expect(await disk.deleteDirectory('many')).toBe(true)
    expect(client.blobs.size).toBe(0)
  })

  test('copy and move', async () => {
    await disk.put('a.txt', 'x')
    await disk.copy('a.txt', 'b.txt')
    expect([...client.blobs.keys()].sort()).toEqual(['a.txt', 'b.txt'])
    await disk.move('b.txt', 'c.txt')
    expect([...client.blobs.keys()].sort()).toEqual(['a.txt', 'c.txt'])
  })

  test('delete takes one path or many', async () => {
    await disk.put('a.txt', 'x')
    await disk.put('b.txt', 'x')
    expect(await disk.delete('a.txt')).toBe(true)
    expect(await disk.delete(['b.txt', 'missing.txt'])).toBe(true)
    expect(client.blobs.size).toBe(0)
  })

  test('private is unsupported; path() has no local path', async () => {
    await expect(disk.put('a', 'x', { visibility: 'private' })).rejects.toBeInstanceOf(UnsupportedOperationError)
    expect(() => new VercelBlobFilesystem(client, { token: TOKEN, visibility: 'private' })).toThrow(UnsupportedOperationError)
    expect(() => disk.path('a')).toThrow(UnsupportedOperationError)
  })

  test('temporaryUrl is the public url', async () => {
    expect(await disk.temporaryUrl('a b.png', new Date(Date.now() + 60_000))).toBe(disk.url('a b.png'))
  })

  test('makeDirectory needs no call', async () => {
    expect(await disk.makeDirectory('empty')).toBe(true)
    expect(client.blobs.size).toBe(0)
  })
})
