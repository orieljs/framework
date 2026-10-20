import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { UploadedFile } from '@orieljs/contracts'
import { FileNotFoundError, LocalFilesystem, PathTraversalError, UnsupportedOperationError } from '@orieljs/filesystem'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'

let root: string
let disk: LocalFilesystem

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'oriel-fs-'))
  disk = new LocalFilesystem({ root })
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const file = (name: string, contents: string, type = 'text/plain'): UploadedFile => {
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
  }
}

describe('basic read/write', () => {
  test('put() then get()/getBytes()/exists()/missing()', async () => {
    expect(await disk.exists('a.txt')).toBe(false)
    expect(await disk.missing('a.txt')).toBe(true)
    expect(await disk.put('a.txt', 'hello')).toBe(true)
    expect(await disk.exists('a.txt')).toBe(true)
    expect(await disk.missing('a.txt')).toBe(false)
    expect(await disk.get('a.txt')).toBe('hello')
    expect(await disk.getBytes('a.txt')).toEqual(new TextEncoder().encode('hello'))
  })

  test('put() creates intermediate directories', async () => {
    await disk.put('a/b/c.txt', 'nested')
    expect(await disk.get('a/b/c.txt')).toBe('nested')
  })

  test('put() accepts a Uint8Array and a ReadableStream', async () => {
    await disk.put('bytes.bin', new Uint8Array([1, 2, 3]))
    expect(await disk.getBytes('bytes.bin')).toEqual(new Uint8Array([1, 2, 3]))

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('streamed'))
        controller.close()
      },
    })
    await disk.put('stream.txt', stream)
    expect(await disk.get('stream.txt')).toBe('streamed')
  })

  test('get() on a missing file throws FileNotFoundError', async () => {
    await expect(disk.get('nope.txt')).rejects.toThrow(FileNotFoundError)
  })

  test('readStream() reads the file as a web ReadableStream', async () => {
    await disk.put('s.txt', 'stream me')
    const stream = await disk.readStream('s.txt')
    const reader = stream.getReader()
    const chunks: Uint8Array[] = []
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
    }
    const text = new TextDecoder().decode(Buffer.concat(chunks.map((c) => Buffer.from(c))))
    expect(text).toBe('stream me')
  })
})

describe('path traversal protection', () => {
  test.each([
    ['../escape.txt'],
    ['a/../../escape.txt'],
    ['/etc/passwd'],
    ['..'],
  ])('rejects %s on every operation', async (bad) => {
    await expect(disk.get(bad)).rejects.toThrow(PathTraversalError)
    await expect(disk.put(bad, 'x')).rejects.toThrow(PathTraversalError)
    await expect(disk.delete(bad)).rejects.toThrow(PathTraversalError)
    await expect(disk.exists(bad)).rejects.toThrow(PathTraversalError)
    await expect(disk.copy(bad, 'ok.txt')).rejects.toThrow(PathTraversalError)
    await expect(disk.copy('ok.txt', bad)).rejects.toThrow(PathTraversalError)
    await expect(disk.makeDirectory(bad)).rejects.toThrow(PathTraversalError)
    await expect(disk.deleteDirectory(bad)).rejects.toThrow(PathTraversalError)
    await expect(disk.move(bad, 'ok.txt')).rejects.toThrow(PathTraversalError)
    await expect(disk.move('ok.txt', bad)).rejects.toThrow(PathTraversalError)
    await expect(disk.size(bad)).rejects.toThrow(PathTraversalError)
    await expect(disk.lastModified(bad)).rejects.toThrow(PathTraversalError)
    await expect(disk.mimeType(bad)).rejects.toThrow(PathTraversalError)
    await expect(disk.getBytes(bad)).rejects.toThrow(PathTraversalError)
    await expect(disk.readStream(bad)).rejects.toThrow(PathTraversalError)
    await expect(disk.files(bad)).rejects.toThrow(PathTraversalError)
    await expect(disk.directories(bad)).rejects.toThrow(PathTraversalError)
    expect(() => disk.path(bad)).toThrow(PathTraversalError)
    await expect(disk.putFileAs(bad, file('a.txt', 'x'), 'a.txt')).rejects.toThrow(PathTraversalError)
  })

  test('putFileAs() rejects a name that climbs out of the root', async () => {
    await expect(disk.putFileAs('docs', file('a.txt', 'x'), '../../x')).rejects.toThrow(PathTraversalError)
    await expect(disk.putFileAs('', file('a.txt', 'x'), '../x')).rejects.toThrow(PathTraversalError)
  })

  test('the root path itself is allowed', async () => {
    await expect(disk.files('')).resolves.toEqual([])
  })
})

describe('delete/copy/move', () => {
  test('delete() removes one or more paths, and is forgiving of missing ones', async () => {
    await disk.put('a.txt', '1')
    await disk.put('b.txt', '2')
    expect(await disk.delete(['a.txt', 'missing.txt'])).toBe(true)
    expect(await disk.exists('a.txt')).toBe(false)
    expect(await disk.exists('b.txt')).toBe(true)
  })

  test('copy() duplicates a file; move() relocates it', async () => {
    await disk.put('src.txt', 'v1')
    await disk.copy('src.txt', 'dst.txt')
    expect(await disk.get('dst.txt')).toBe('v1')
    expect(await disk.exists('src.txt')).toBe(true)

    await disk.move('dst.txt', 'moved/dst.txt')
    expect(await disk.exists('dst.txt')).toBe(false)
    expect(await disk.get('moved/dst.txt')).toBe('v1')
  })

  test('copy() from a missing file throws FileNotFoundError', async () => {
    await expect(disk.copy('nope.txt', 'x.txt')).rejects.toThrow(FileNotFoundError)
  })
})

describe('metadata', () => {
  test('size() and lastModified()', async () => {
    await disk.put('a.txt', 'hello')
    expect(await disk.size('a.txt')).toBe(5)
    expect(await disk.lastModified('a.txt')).toBeInstanceOf(Date)
  })

  test('mimeType() guesses from the extension, undefined when unrecognized', async () => {
    await disk.put('a.png', 'x')
    await disk.put('a.mystery', 'x')
    expect(await disk.mimeType('a.png')).toBe('image/png')
    expect(await disk.mimeType('a.mystery')).toBeUndefined()
  })

  test('path() returns the absolute local path', async () => {
    await disk.put('a.txt', 'x')
    expect(disk.path('a.txt')).toBe(join(root, 'a.txt'))
  })
})

describe('listing and directories', () => {
  test('files()/directories() are non-recursive by default, recursive on request', async () => {
    await disk.put('a.txt', '1')
    await disk.put('sub/b.txt', '2')
    await disk.put('sub/deep/c.txt', '3')

    expect(await disk.files('')).toEqual(['a.txt'])
    expect(await disk.directories('')).toEqual(['sub'])
    expect(await disk.files('', true)).toEqual(['a.txt', 'sub/b.txt', 'sub/deep/c.txt'])
    expect(await disk.directories('', true)).toEqual(['sub', 'sub/deep'])
  })

  test('files() on a missing directory returns an empty array', async () => {
    expect(await disk.files('nope')).toEqual([])
  })

  test('makeDirectory() then deleteDirectory()', async () => {
    await disk.makeDirectory('empty/nested')
    expect(await disk.directories('empty')).toEqual(['empty/nested'])
    await disk.deleteDirectory('empty')
    expect(await disk.exists('empty')).toBe(false)
  })
})

describe('uploads (putFile/putFileAs)', () => {
  test('putFile() stores under a generated unique name, preserving the extension', async () => {
    const a = await disk.putFile('avatars', file('me.png', 'img-a', 'image/png'))
    const b = await disk.putFile('avatars', file('me.png', 'img-b', 'image/png'))
    expect(a).toMatch(/^avatars\/[A-Za-z0-9]{40}\.png$/)
    expect(b).toMatch(/^avatars\/[A-Za-z0-9]{40}\.png$/)
    expect(a).not.toBe(b)
    expect(await disk.get(a)).toBe('img-a')
    expect(await disk.get(b)).toBe('img-b')
  })

  test('putFile() drops a client extension that is not purely alphanumeric', async () => {
    for (const extension of ['/../../escape', 'png/../../x', 'p\\ng', 'tar.gz', ' png']) {
      const upload = { ...file('upload', 'data'), extension: () => extension }
      const path = await disk.putFile('avatars', upload)
      expect(path).toMatch(/^avatars\/[A-Za-z0-9]{40}$/)
      expect(await disk.get(path)).toBe('data')
    }
    const upper = await disk.putFile('avatars', { ...file('upload', 'data'), extension: () => 'PNG' })
    expect(upper).toMatch(/^avatars\/[A-Za-z0-9]{40}\.PNG$/)
    expect(await disk.files('')).toEqual([])
  })

  test('putFileAs() stores under the exact given name', async () => {
    const path = await disk.putFileAs('docs', file('report.pdf', 'pdf-bytes', 'application/pdf'), 'annual.pdf')
    expect(path).toBe('docs/annual.pdf')
    expect(await disk.get(path)).toBe('pdf-bytes')
  })
})

describe('url() and temporaryUrl()', () => {
  test('url() joins the configured base URL and the path', async () => {
    const publicDisk = new LocalFilesystem({ root, url: 'http://localhost/storage' })
    expect(publicDisk.url('a/b.txt')).toBe('http://localhost/storage/a/b.txt')
  })

  test('url() throws when no url is configured (the private local disk)', () => {
    expect(() => disk.url('a.txt')).toThrow(UnsupportedOperationError)
  })

  test('temporaryUrl() always throws on a local disk', async () => {
    await expect(disk.temporaryUrl('a.txt', new Date())).rejects.toThrow(UnsupportedOperationError)
  })
})

describe('visibility', () => {
  test('put() with options.visibility chmods the file', async () => {
    await disk.put('secret.txt', 'x', { visibility: 'private' })
    const { statSync } = await import('node:fs')
    const mode = statSync(join(root, 'secret.txt')).mode & 0o777
    expect(mode).toBe(0o600)
  })

  test('the disk default visibility applies when no per-call option is given', async () => {
    const publicDisk = new LocalFilesystem({ root, visibility: 'public' })
    await publicDisk.put('open.txt', 'x')
    const { statSync } = await import('node:fs')
    const mode = statSync(join(root, 'open.txt')).mode & 0o777
    expect(mode).toBe(0o644)
  })
})
