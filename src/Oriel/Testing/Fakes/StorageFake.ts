import { randomBytes } from 'node:crypto'
import { posix } from 'node:path'
import { ConfigRepository, FilesystemManager, type ErrorKind, type Filesystem, type OrielError, type PutOptions, type UploadedFile } from '@orieljs/contracts'
import { assert, fail } from '../assert'
import { bound, install } from './support'

/**
 * The fake disk's failures, named and worded like Filesystem's PathTraversalError and FileNotFoundError (10).
 * Not an HTTP condition: kind 'Server', so the app reports them and renders a 500, as with a real disk.
 */
class FakeDiskError extends Error implements OrielError {
  readonly kind: ErrorKind = 'Server'
  readonly status = 500
  constructor(name: 'PathTraversalError' | 'FileNotFoundError', message: string, readonly path: string) {
    super(message)
    this.name = name
  }
}

interface StoredFile {
  bytes: Uint8Array
  visibility: 'public' | 'private'
  mimeType: string | undefined
  modified: Date
}

const MIME: Record<string, string> = {
  txt: 'text/plain', html: 'text/html', css: 'text/css', js: 'text/javascript', json: 'application/json', csv: 'text/csv',
  pdf: 'application/pdf', zip: 'application/zip', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', svg: 'image/svg+xml', mp3: 'audio/mpeg', mp4: 'video/mp4',
}

/** By the extension as PHP's pathinfo() reads it: after the last dot of the base name ('.pdf' is a PDF, 'pdf' isn't). */
export function guessMimeType(path: string): string | undefined {
  const base = path.slice(path.lastIndexOf('/') + 1)
  const dot = base.lastIndexOf('.')
  const extension = dot === -1 ? '' : base.slice(dot + 1).toLowerCase()
  return Object.hasOwn(MIME, extension) ? MIME[extension] : undefined
}

/**
 * The type a real disk gives an extension: a copy of Filesystem's table (its mimeFromExtension(); a test keeps the two
 * equal), so the fake disk's mimeType() answers as theirs do. guessMimeType() above stays FakeFile's smaller table.
 */
const DISK_TYPES: Record<string, string> = {
  txt: 'text/plain',
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  csv: 'text/csv',
  md: 'text/markdown',
  js: 'text/javascript',
  mjs: 'text/javascript',
  json: 'application/json',
  xml: 'application/xml',
  pdf: 'application/pdf',
  zip: 'application/zip',
  gz: 'application/gzip',
  tar: 'application/x-tar',
  '7z': 'application/x-7z-compressed',
  rar: 'application/vnd.rar',
  epub: 'application/epub+zip',
  rtf: 'application/rtf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  bmp: 'image/bmp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  heic: 'image/heic',
  heif: 'image/heif',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  flac: 'audio/flac',
  aac: 'audio/aac',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  ogv: 'video/ogg',
  avi: 'video/x-msvideo',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  wasm: 'application/wasm',
}

function diskType(extension: string): string | undefined {
  const key = extension.replace(/^\./, '').toLowerCase()
  return Object.hasOwn(DISK_TYPES, key) ? DISK_TYPES[key] : undefined
}

/** Laravel's hashName(): 40 random alphanumerics plus the extension. */
function hashName(file: UploadedFile): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
  const name = [...randomBytes(40)].map((byte) => alphabet[byte % alphabet.length]).join('')
  const extension = file.extension()
  return extension === '' ? name : `${name}.${extension}`
}

/** Disk-relative path without leading/trailing slashes; a `..` that would climb above the root is rejected. */
function normalize(path: string): string {
  const parts: string[] = []
  for (const segment of path.replaceAll('\\', '/').split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment !== '..') parts.push(segment)
    else if (parts.pop() === undefined) {
      throw new FakeDiskError('PathTraversalError', `Path traversal detected: "${path}" resolves outside the disk root.`, path)
    }
  }
  return parts.join('/')
}

const within = (path: string, directory: string) => directory === '' || path.startsWith(`${directory}/`)

/**
 * An in-memory disk implementing the Filesystem contract, with Laravel's fake-disk assertions. (Laravel's fake
 * writes to storage/framework/testing/disks; this one keeps files in memory, so there's nothing to clean up.)
 */
export class FakeDisk implements Filesystem {
  /** Stored files by normalized path. */
  readonly stored = new Map<string, StoredFile>()
  /** Directories made explicitly (others exist because files are in them). */
  readonly made = new Set<string>()

  constructor(readonly name: string, private readonly urlPrefix = `/storage`) {}

  async exists(path: string): Promise<boolean> {
    const key = normalize(path)
    return this.stored.has(key) || this.isDirectory(key)
  }

  async missing(path: string): Promise<boolean> {
    return !(await this.exists(path))
  }

  async get(path: string): Promise<string> {
    return new TextDecoder().decode(this.read(path).bytes)
  }

  async getBytes(path: string): Promise<Uint8Array> {
    return this.read(path).bytes.slice()
  }

  async readStream(path: string): Promise<ReadableStream<Uint8Array>> {
    const bytes = this.read(path).bytes.slice()
    return new ReadableStream({
      start(controller) {
        controller.enqueue(bytes)
        controller.close()
      },
    })
  }

  async put(path: string, contents: string | Uint8Array | ReadableStream<Uint8Array>, options: PutOptions = {}): Promise<boolean> {
    const key = normalize(path)
    const bytes = typeof contents === 'string' ? new TextEncoder().encode(contents) : contents instanceof Uint8Array ? contents.slice() : await collect(contents)
    this.write(key, bytes, options.mimeType ?? diskType(posix.extname(key)), options)
    return true
  }

  putFile(directory: string, file: UploadedFile, options: PutOptions = {}): Promise<string> {
    return this.putFileAs(directory, file, hashName(file), options)
  }

  /**
   * The upload's own type, as the S3 disk sends it: its extension(), never the MIME type the client sent as such nor
   * the stored name's type.
   */
  async putFileAs(directory: string, file: UploadedFile, name: string, options: PutOptions = {}): Promise<string> {
    const path = normalize(`${directory}/${name}`)
    this.write(path, new Uint8Array(await file.arrayBuffer()), options.mimeType ?? diskType(file.extension()), options)
    return path
  }

  private write(key: string, bytes: Uint8Array, mimeType: string | undefined, options: PutOptions): void {
    this.stored.set(key, { bytes, visibility: options.visibility ?? 'private', mimeType, modified: new Date() })
  }

  async delete(paths: string | string[]): Promise<boolean> {
    for (const path of [paths].flat()) this.stored.delete(normalize(path))
    return true
  }

  async copy(from: string, to: string): Promise<boolean> {
    const file = this.read(from)
    this.stored.set(normalize(to), { ...file, bytes: file.bytes.slice(), modified: new Date() })
    return true
  }

  async move(from: string, to: string): Promise<boolean> {
    await this.copy(from, to)
    this.stored.delete(normalize(from))
    return true
  }

  async size(path: string): Promise<number> {
    return this.read(path).bytes.byteLength
  }

  async lastModified(path: string): Promise<Date> {
    return this.read(path).modified
  }

  async mimeType(path: string): Promise<string | undefined> {
    return this.read(path).mimeType
  }

  url(path: string): string {
    return `${this.urlPrefix}/${normalize(path)}`
  }

  async temporaryUrl(path: string, expiresAt: Date): Promise<string> {
    return `${this.url(path)}?expiration=${Math.floor(expiresAt.getTime() / 1000)}`
  }

  async files(directory = '', recursive = false): Promise<string[]> {
    const dir = normalize(directory)
    return [...this.stored.keys()].filter((path) => within(path, dir) && (recursive || !path.slice(dir === '' ? 0 : dir.length + 1).includes('/'))).sort()
  }

  async directories(directory = '', recursive = false): Promise<string[]> {
    const dir = normalize(directory)
    const all = new Set<string>([...this.made])
    for (const path of this.stored.keys()) {
      const parts = path.split('/').slice(0, -1)
      for (let i = 1; i <= parts.length; i++) all.add(parts.slice(0, i).join('/'))
    }
    return [...all].filter((path) => within(path, dir) && path !== dir && (recursive || !path.slice(dir === '' ? 0 : dir.length + 1).includes('/'))).sort()
  }

  async makeDirectory(path: string): Promise<boolean> {
    this.made.add(normalize(path))
    return true
  }

  async deleteDirectory(path: string): Promise<boolean> {
    const dir = normalize(path)
    for (const file of [...this.stored.keys()]) if (within(file, dir)) this.stored.delete(file)
    for (const directory of [...this.made]) if (directory === dir || within(directory, dir)) this.made.delete(directory)
    return true
  }

  /** A virtual absolute path (the files only exist in memory). */
  path(path: string): string {
    return `/fake-disks/${this.name}/${normalize(path)}`
  }

  // Assertions (Laravel's FilesystemAdapter test helpers) -----------------------------------------------------

  /** The file(s) exist; with `content`, the (single) file has exactly that content. */
  async assertExists(path: string | string[], content?: string): Promise<this> {
    for (const one of [path].flat()) {
      assert(this.stored.has(normalize(one)), `Unable to find a file or directory at path [${one}].`)
      if (content !== undefined) {
        const actual = await this.get(one)
        assert(actual === content, `File or directory [${one}] was found, but content [${actual}] does not match [${content}].`, { actual, expected: content })
      }
    }
    return this
  }

  async assertMissing(path: string | string[]): Promise<this> {
    for (const one of [path].flat()) assert(!this.stored.has(normalize(one)), `Found unexpected file or directory at path [${one}].`)
    return this
  }

  async assertDirectoryEmpty(path: string): Promise<this> {
    const files = await this.files(path, true)
    assert(files.length === 0, `Directory [${path}] is not empty.`, { actual: files })
    return this
  }

  async assertCount(path: string, count: number, recursive = false): Promise<this> {
    const actual = (await this.files(path, recursive)).length
    assert(actual === count, `Expected [${count}] files at [${path}], but found [${actual}].`, { actual, expected: count })
    return this
  }

  private read(path: string): StoredFile {
    const file = this.stored.get(normalize(path))
    if (file === undefined) throw new FakeDiskError('FileNotFoundError', `File not found at path: ${path}`, path)
    return file
  }

  private isDirectory(key: string): boolean {
    return this.made.has(key) || [...this.stored.keys()].some((path) => key !== '' && path.startsWith(`${key}/`))
  }
}

async function collect(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const chunks: Uint8Array[] = []
  for await (const chunk of stream) chunks.push(chunk)
  const out = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.byteLength, 0))
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

/**
 * Laravel's Storage::fake('avatars'): swaps the FilesystemManager for one whose faked disks live in memory
 * (other disks still reach the real manager). Returns the fake disk.
 */
export class StorageFake implements FilesystemManager {
  readonly disks = new Map<string, FakeDisk>()

  constructor(readonly manager: FilesystemManager | undefined, private readonly defaultDisk: string) {}

  static fake(disk?: string): FakeDisk {
    const current = bound(FilesystemManager)
    const config = bound(ConfigRepository)
    const fake = current instanceof StorageFake ? current : install(FilesystemManager, new StorageFake(current, config?.get<string>('filesystems.default', 'local') ?? 'local'))
    const name = disk ?? fake.defaultDisk
    const faked = new FakeDisk(name)
    fake.disks.set(name, faked)
    return faked
  }

  disk(name?: string): Filesystem {
    const disk = name ?? this.defaultDisk
    const faked = this.disks.get(disk)
    if (faked !== undefined) return faked
    if (this.manager === undefined) fail(`Disk [${disk}] is not faked and there is no real FilesystemManager.`)
    return this.manager.disk(disk)
  }

  extend(driver: string, factory: (config: Record<string, unknown>) => Filesystem): void {
    this.manager?.extend(driver, factory)
  }

  exists(path: string) { return this.disk().exists(path) }
  missing(path: string) { return this.disk().missing(path) }
  get(path: string) { return this.disk().get(path) }
  getBytes(path: string) { return this.disk().getBytes(path) }
  readStream(path: string) { return this.disk().readStream(path) }
  put(path: string, contents: string | Uint8Array | ReadableStream<Uint8Array>, options?: PutOptions) { return this.disk().put(path, contents, options) }
  putFile(directory: string, file: UploadedFile, options?: PutOptions) { return this.disk().putFile(directory, file, options) }
  putFileAs(directory: string, file: UploadedFile, name: string, options?: PutOptions) { return this.disk().putFileAs(directory, file, name, options) }
  delete(paths: string | string[]) { return this.disk().delete(paths) }
  copy(from: string, to: string) { return this.disk().copy(from, to) }
  move(from: string, to: string) { return this.disk().move(from, to) }
  size(path: string) { return this.disk().size(path) }
  lastModified(path: string) { return this.disk().lastModified(path) }
  mimeType(path: string) { return this.disk().mimeType(path) }
  url(path: string) { return this.disk().url(path) }
  temporaryUrl(path: string, expiresAt: Date) { return this.disk().temporaryUrl(path, expiresAt) }
  files(directory?: string, recursive?: boolean) { return this.disk().files(directory, recursive) }
  directories(directory?: string, recursive?: boolean) { return this.disk().directories(directory, recursive) }
  makeDirectory(path: string) { return this.disk().makeDirectory(path) }
  deleteDirectory(path: string) { return this.disk().deleteDirectory(path) }
  path(path: string) { return this.disk().path(path) }
}
