import { ConfigRepository, FilesystemManager, type Application, type Filesystem, type UploadedFile } from '@orieljs/contracts'
import { mimeFromExtension } from '@orieljs/filesystem'
import { FormUploadedFile } from '@orieljs/http'
import { FakeDisk, FakeFile, StorageFake } from '@orieljs/testing'
import { describe, expect, test } from 'vitest'
import { KernelTest } from './support/app'

class StorageTest extends KernelTest {
  protected override defineEnvironment(app: Application): void {
    super.defineEnvironment(app)
    app.make(ConfigRepository).set('filesystems.default', 'local')
    const s3 = { name: 's3', url: (path: string) => `https://s3.test/${path}` } as unknown as Filesystem
    app.instance(FilesystemManager, { disk: (name?: string) => (name === 's3' ? s3 : undefined), extend() {} } as unknown as FilesystemManager)
  }
}

const t = StorageTest.boot()

/** Every extension Filesystem's table names, plus a few it doesn't. */
const DISK_EXTENSIONS = [
  'txt', 'html', 'htm', 'css', 'csv', 'md', 'js', 'mjs', 'json', 'xml', 'pdf', 'zip', 'gz', 'tar', '7z', 'rar', 'epub',
  'rtf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif',
  'svg', 'ico', 'bmp', 'tif', 'tiff', 'heic', 'heif', 'mp3', 'm4a', 'wav', 'ogg', 'oga', 'opus', 'flac', 'aac', 'mp4',
  'mov', 'webm', 'ogv', 'avi', 'woff', 'woff2', 'ttf', 'otf', 'wasm', 'tsv', 'mystery',
]
const storage = () => t.app.make(FilesystemManager)

const upload = (name: string, contents: string, mimeType = 'image/png'): UploadedFile => ({
  clientName: name,
  mimeType,
  size: contents.length,
  extension: () => name.split('.').pop() ?? '',
  clientExtension: () => name.split('.').pop() ?? '',
  hashName: () => 'not-used',
  arrayBuffer: async () => new TextEncoder().encode(contents).buffer as ArrayBuffer,
  text: async () => contents,
  stream: () => new Blob([contents]).stream(),
  store: async () => '',
  storeAs: async () => '',
})

describe('StorageFake', () => {
  test('fake() swaps in an in-memory disk; other disks still reach the real manager', async () => {
    const avatars = StorageFake.fake('avatars')
    expect(avatars).toBeInstanceOf(FakeDisk)
    expect(storage().disk('avatars')).toBe(avatars)
    expect(storage().disk('s3').url('a')).toBe('https://s3.test/a')
    const local = StorageFake.fake()
    expect(storage().disk()).toBe(local)
    await storage().put('default.txt', 'on the default disk')
    await local.assertExists('default.txt', 'on the default disk')
  })

  test('put/get/exists/delete/copy/move/size/mimeType/url, with Laravel\'s assertions', async () => {
    const disk = StorageFake.fake('public')
    await disk.put('docs/readme.txt', 'hello')
    await disk.put('docs/a/b.json', new TextEncoder().encode('{}'))
    await disk.put('stream.txt', new ReadableStream({ start: (c) => { c.enqueue(new TextEncoder().encode('streamed')); c.close() } }))
    expect(await disk.get('docs/readme.txt')).toBe('hello')
    expect(await disk.get('stream.txt')).toBe('streamed')
    expect(await disk.exists('docs')).toBe(true)
    expect(await disk.missing('nope.txt')).toBe(true)
    expect(await disk.size('docs/readme.txt')).toBe(5)
    expect(await disk.mimeType('docs/a/b.json')).toBe('application/json')
    expect(disk.url('docs/readme.txt')).toBe('/storage/docs/readme.txt')
    expect(await disk.temporaryUrl('x.txt', new Date(10_000))).toBe('/storage/x.txt?expiration=10')
    await disk.copy('docs/readme.txt', 'copy.txt')
    await disk.move('copy.txt', 'moved.txt')
    await disk.assertExists(['docs/readme.txt', 'moved.txt']).then((d) => d.assertMissing('copy.txt'))
    expect(await disk.files('docs')).toEqual(['docs/readme.txt'])
    expect(await disk.files('docs', true)).toEqual(['docs/a/b.json', 'docs/readme.txt'])
    expect(await disk.directories()).toEqual(['docs'])
    expect(await disk.directories('', true)).toEqual(['docs', 'docs/a'])
    await disk.assertCount('docs', 1)
    await disk.assertCount('docs', 2, true)
    await disk.delete(['moved.txt', 'stream.txt'])
    await disk.assertMissing('moved.txt')
    await disk.deleteDirectory('docs')
    await disk.assertDirectoryEmpty('docs')
    await expect(disk.assertExists('docs/readme.txt')).rejects.toThrow('Unable to find a file or directory at path [docs/readme.txt].')
    await disk.put('a.txt', 'x')
    await expect(disk.assertExists('a.txt', 'y')).rejects.toThrow('content [x] does not match [y]')
    await expect(disk.assertMissing('a.txt')).rejects.toThrow('Found unexpected file or directory at path [a.txt].')
    await expect(disk.assertDirectoryEmpty('')).rejects.toThrow('is not empty')
    await expect(disk.get('missing.txt')).rejects.toThrow('File not found at path: missing.txt')
    await expect(disk.get('missing.txt')).rejects.toMatchObject({ name: 'FileNotFoundError', kind: 'Server', status: 500 })
  })

  test('paths cannot escape the disk root', async () => {
    const disk = StorageFake.fake()
    await expect(disk.put('../secrets.txt', 'x')).rejects.toThrow('Path traversal detected: "../secrets.txt" resolves outside the disk root.')
    await expect(disk.get('a/../../b')).rejects.toMatchObject({ name: 'PathTraversalError', kind: 'Server', status: 500 })
    await disk.put('./a//b.txt', 'ok')
    await disk.assertExists('a/b.txt')
    await disk.put('a/../c.txt', 'inside') // a `..` that stays inside the root is fine
    await disk.assertExists('c.txt', 'inside')
  })

  test('putFile stores under a 40-character hash name; putFileAs under the given name', async () => {
    const disk = StorageFake.fake('avatars')
    const path = await storage().disk('avatars').putFile('users/1', upload('me.png', 'png-bytes'))
    expect(path).toMatch(/^users\/1\/[A-Za-z0-9]{40}\.png$/)
    await disk.assertExists(path, 'png-bytes')
    expect(await disk.mimeType(path)).toBe('image/png')
    expect(await disk.putFileAs('users/1', upload('me.png', 'x'), 'avatar.png')).toBe('users/1/avatar.png')
  })

  test('an upload takes its own type, as the S3 disk sends it, never the client\'s type or the stored name\'s', async () => {
    const disk = StorageFake.fake('avatars')
    const polyglot = { ...upload('evil.html', 'png-bytes', 'text/html'), extension: () => 'png' }
    expect(await disk.mimeType(await disk.putFileAs('users/1', polyglot, 'avatar.html'))).toBe('image/png')
    // A request's upload, named by its bytes: BMP, a type guessMimeType()'s smaller table doesn't name.
    expect(await disk.mimeType(await disk.putFile('users/1', await FormUploadedFile.fromFile(FakeFile.create('scan.bmp'))))).toBe('image/bmp')
    const unknown = { ...polyglot, extension: () => '' }
    expect(await disk.mimeType(await disk.putFileAs('users/1', unknown, 'page.html'))).toBeUndefined()
    expect(await disk.mimeType(await disk.putFileAs('users/1', { ...unknown, extension: () => 'constructor' }, 'a.png'))).toBeUndefined()
    expect(await disk.mimeType(await disk.putFileAs('users/1', polyglot, 'a', { mimeType: 'application/x-custom' }))).toBe('application/x-custom')
    expect(await disk.mimeType(await disk.putFileAs('users/1', polyglot, 'b', { mimeType: undefined }))).toBe('image/png')
  })

  test('put() takes its path\'s type, as the real disks give it', async () => {
    const disk = StorageFake.fake()
    // The real disks' extension table (Filesystem's mimeFromExtension): the fake keeps its own copy in step.
    for (const extension of DISK_EXTENSIONS) {
      await disk.put(`files/a.${extension.toUpperCase()}`, 'x')
      expect([extension, await disk.mimeType(`files/a.${extension.toUpperCase()}`)]).toEqual([extension, mimeFromExtension(extension)])
    }
    await disk.put('html', 'x')
    await disk.put('a.c/blob', 'x')
    await disk.put('a.constructor', 'x')
    expect([await disk.mimeType('html'), await disk.mimeType('a.c/blob'), await disk.mimeType('a.constructor')]).toEqual([undefined, undefined, undefined])
  })

  test('the next test has the real manager again', () => {
    expect(storage()).not.toBeInstanceOf(StorageFake)
  })
})

describe('FakeFile', () => {
  test('create() makes a file of the given size and type', async () => {
    const file = FakeFile.create('document.pdf', 2)
    expect(file.name).toBe('document.pdf')
    expect(file.size).toBe(2048)
    expect(file.type).toBe('application/pdf')
    expect(FakeFile.create('x.bin', 0, 'application/x-custom').type).toBe('application/x-custom')
  })

  test('image() makes a real PNG with the requested dimensions', async () => {
    const file = FakeFile.image('avatar.png', 3, 2)
    const bytes = new Uint8Array(await file.arrayBuffer())
    expect([...bytes.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
    const view = new DataView(bytes.buffer)
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([3, 2])
    expect(file.type).toBe('image/png')
    expect(FakeFile.image('photo.jpg').type).toBe('image/jpeg')
  })
})
