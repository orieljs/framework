import type { UploadedFile } from '@orieljs/contracts'
import { FileNotFoundError, S3Filesystem, UnsupportedOperationError } from '@orieljs/filesystem'
import { beforeEach, describe, expect, test } from 'vitest'
import { FakeS3Client } from './support/FakeS3Client'

let client: FakeS3Client
let disk: S3Filesystem

beforeEach(() => {
  client = new FakeS3Client()
  disk = new S3Filesystem(client, { bucket: 'test-bucket' })
})

const file = (name: string, contents: string, type = 'image/png'): UploadedFile => {
  const blob = new Blob([contents], { type })
  return {
    clientName: name,
    mimeType: type,
    size: blob.size,
    extension: () => (name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : ''),
    arrayBuffer: () => blob.arrayBuffer(),
    store: () => {
      throw new Error('not used')
    },
    storeAs: () => {
      throw new Error('not used')
    },
  }
}

describe('basic read/write', () => {
  test('put() then get()/getBytes()/exists()/missing(), through real Command classes', async () => {
    expect(await disk.exists('a.txt')).toBe(false)
    expect(await disk.put('a.txt', 'hello')).toBe(true)
    expect(await disk.exists('a.txt')).toBe(true)
    expect(await disk.missing('a.txt')).toBe(false)
    expect(await disk.get('a.txt')).toBe('hello')
    expect(await disk.getBytes('a.txt')).toEqual(new TextEncoder().encode('hello'))
    expect(client.calls).toEqual(['HeadObject', 'PutObject', 'HeadObject', 'HeadObject', 'GetObject', 'GetObject'])
  })

  test('get() on a missing key throws FileNotFoundError', async () => {
    await expect(disk.get('nope.txt')).rejects.toThrow(FileNotFoundError)
  })

  test('readStream() reads the object as a web ReadableStream', async () => {
    await disk.put('s.txt', 'stream me')
    const stream = await disk.readStream('s.txt')
    const reader = stream.getReader()
    const { value } = await reader.read()
    expect(new TextDecoder().decode(value)).toBe('stream me')
  })
})

describe('delete/copy/move', () => {
  test('delete() removes one or more keys', async () => {
    await disk.put('a.txt', '1')
    await disk.put('b.txt', '2')
    expect(await disk.delete(['a.txt', 'b.txt'])).toBe(true)
    expect(await disk.exists('a.txt')).toBe(false)
    expect(await disk.exists('b.txt')).toBe(false)
  })

  test('copy() duplicates an object; move() relocates it', async () => {
    await disk.put('src.txt', 'v1')
    await disk.copy('src.txt', 'dst.txt')
    expect(await disk.get('dst.txt')).toBe('v1')
    expect(await disk.exists('src.txt')).toBe(true)

    await disk.move('dst.txt', 'moved/dst.txt')
    expect(await disk.exists('dst.txt')).toBe(false)
    expect(await disk.get('moved/dst.txt')).toBe('v1')
  })

  test('copy() from a missing key throws FileNotFoundError', async () => {
    await expect(disk.copy('nope.txt', 'x.txt')).rejects.toThrow(FileNotFoundError)
  })
})

describe('metadata', () => {
  test('size(), lastModified() and mimeType() come from HeadObject', async () => {
    await disk.put('a.txt', 'hello', { mimeType: 'text/plain' })
    expect(await disk.size('a.txt')).toBe(5)
    expect(await disk.lastModified('a.txt')).toBeInstanceOf(Date)
    expect(await disk.mimeType('a.txt')).toBe('text/plain')
  })

  test('path() throws: s3 disks have no local path', () => {
    expect(() => disk.path('a.txt')).toThrow(UnsupportedOperationError)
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

  test('non-recursive files()/directories() read every page of a listing, not just the first', async () => {
    client.pageSize = 2
    for (const name of ['a', 'b', 'c', 'd', 'e']) await disk.put(`dir/${name}.txt`, name)
    for (const name of ['x', 'y', 'z']) await disk.put(`dir/${name}/inner.txt`, name)

    expect(await disk.files('dir')).toEqual(['dir/a.txt', 'dir/b.txt', 'dir/c.txt', 'dir/d.txt', 'dir/e.txt'])
    expect(await disk.directories('dir')).toEqual(['dir/x', 'dir/y', 'dir/z'])
    expect(await disk.files('dir', true)).toHaveLength(8)
  })

  test('makeDirectory() writes a zero-byte marker object; deleteDirectory() removes everything under the prefix', async () => {
    await disk.makeDirectory('empty')
    expect(await disk.directories('')).toEqual(['empty'])

    await disk.put('trash/a.txt', '1')
    await disk.put('trash/b.txt', '2')
    await disk.deleteDirectory('trash')
    expect(await disk.files('trash', true)).toEqual([])
  })
})

describe('uploads (putFile/putFileAs)', () => {
  test('putFile() stores under a generated unique name, preserving the extension', async () => {
    const a = await disk.putFile('avatars', file('me.png', 'img-a'))
    expect(a).toMatch(/^avatars\/[A-Za-z0-9]{40}\.png$/)
    expect(await disk.get(a)).toBe('img-a')
  })

  test('putFile() drops a client extension that is not purely alphanumeric', async () => {
    const path = await disk.putFile('avatars', { ...file('upload', 'data'), extension: () => 'png/../../x' })
    expect(path).toMatch(/^avatars\/[A-Za-z0-9]{40}$/)
  })

  test('putFileAs() stores under the exact given name', async () => {
    const path = await disk.putFileAs('docs', file('report.pdf', 'pdf-bytes', 'application/pdf'), 'annual.pdf')
    expect(path).toBe('docs/annual.pdf')
    expect(await disk.get(path)).toBe('pdf-bytes')
  })

  test('an upload is sent with its own type, never the client\'s type or the stored name\'s', async () => {
    // extension() is what a request upload's bytes show: a PNG with HTML after its header, sent as text/html.
    const polyglot = { ...file('evil.html', 'png-bytes', 'text/html'), extension: () => 'png' }
    expect(await disk.mimeType(await disk.putFile('avatars', polyglot))).toBe('image/png')
    expect(await disk.mimeType(await disk.putFileAs('avatars', polyglot, '1.html'))).toBe('image/png')
    expect(await disk.mimeType(await disk.putFileAs('avatars', { ...polyglot, extension: () => 'AVIF' }, '1'))).toBe('image/avif')
    expect(await disk.mimeType(await disk.putFileAs('docs', { ...polyglot, extension: () => 'docx' }, 'cv'))).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    )
  })

  test('an upload of no known type is sent with no type, whatever its name or the client claims', async () => {
    const unknown = { ...file('page.html', '<script>', 'text/html'), extension: () => '' }
    expect(await disk.mimeType(await disk.putFileAs('uploads', unknown, 'page.html'))).toBeUndefined()
    expect(await disk.mimeType(await disk.putFileAs('uploads', { ...unknown, extension: () => 'constructor' }, 'a.png'))).toBeUndefined()
    expect(await disk.mimeType(await disk.putFileAs('uploads', { ...unknown, extension: () => '__proto__' }, 'a.png'))).toBeUndefined()
  })

  test('put() sends the type of its path when none is given', async () => {
    await disk.put('a/b.c/photo.PNG', 'x')
    await disk.put('a.c/blob', 'x')
    await disk.put('clip.mov', 'x')
    expect(await disk.mimeType('a/b.c/photo.PNG')).toBe('image/png')
    expect(await disk.mimeType('a.c/blob')).toBeUndefined()
    expect(await disk.mimeType('clip.mov')).toBe('video/quicktime')
  })

  test('an explicit mimeType option wins; one left undefined keeps the type', async () => {
    const upload = { ...file('a.bin', 'x', 'text/html'), extension: () => 'png' }
    expect(await disk.mimeType(await disk.putFileAs('docs', upload, 'a', { mimeType: 'application/x-custom' }))).toBe('application/x-custom')
    expect(await disk.mimeType(await disk.putFileAs('docs', upload, 'b', { visibility: 'public', mimeType: undefined }))).toBe('image/png')
    await disk.put('c.png', 'x', { visibility: 'public', mimeType: undefined })
    expect(await disk.mimeType('c.png')).toBe('image/png')
  })
})

describe('url()', () => {
  test('a configured url wins', () => {
    const cdn = new S3Filesystem(client, { bucket: 'test-bucket', url: 'https://cdn.example.com' })
    expect(cdn.url('a/b.txt')).toBe('https://cdn.example.com/a/b.txt')
  })

  test('falls back to the virtual-hosted S3 URL', () => {
    expect(disk.url('a.txt')).toBe('https://test-bucket.s3.amazonaws.com/a.txt')
  })

  test('path-style endpoints put the bucket in the path', () => {
    const pathStyle = new S3Filesystem(client, {
      bucket: 'test-bucket',
      endpoint: 'http://localhost:9000',
      usePathStyleEndpoint: true,
    })
    expect(pathStyle.url('a.txt')).toBe('http://localhost:9000/test-bucket/a.txt')
  })
})
