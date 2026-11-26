import { createReadStream, createWriteStream, type Dirent } from 'node:fs'
import { chmod, copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { UrlGenerator, type Filesystem, type PutOptions, type UploadedFile } from '@orieljs/contracts'
import { app } from '@orieljs/support'
import { FileNotFoundError, UnsupportedOperationError } from './errors'
import { mimeFromExtension } from './mime'
import { joinDiskPath, resolveDiskPath, uniqueFileName } from './paths'

export interface LocalDiskConfig {
  /** Absolute (or app-relative, already resolved by the caller) root directory for this disk. */
  root: string
  /** Public base URL for `url()`. Omit to make `url()` throw, like Laravel's private `local` disk. */
  url?: string
  /** Default visibility for files/directories written without an explicit `options.visibility`. */
  visibility?: 'public' | 'private'
  /**
   * Laravel 11's `serve`: a route under the disk's URL path (else `/storage`) serves its files, and `temporaryUrl()`
   * signs links to it. A private disk's links need their signature; a public disk's files are served to anyone.
   */
  serve?: boolean
}

const FILE_MODE = { public: 0o644, private: 0o600 } as const
const DIR_MODE = { public: 0o755, private: 0o700 } as const

/** A local disk (Laravel's `local` and `public` drivers are both this class, with different config). */
export class LocalFilesystem implements Filesystem {
  private readonly root: string

  /** `disk` is the disk's name in config('filesystems.disks'), which names its `storage.<disk>` route. */
  constructor(
    private readonly config: LocalDiskConfig,
    private readonly disk?: string,
  ) {
    this.root = resolve(config.root)
  }

  private resolve(path: string): string {
    return resolveDiskPath(this.root, path)
  }

  private async statOrThrow(path: string, full: string) {
    try {
      return await stat(full)
    } catch {
      throw new FileNotFoundError(path)
    }
  }

  async exists(path: string): Promise<boolean> {
    const full = this.resolve(path)
    try {
      await stat(full)
      return true
    } catch {
      return false
    }
  }

  async missing(path: string): Promise<boolean> {
    return !(await this.exists(path))
  }

  /** Whether a file (not a directory) is at the path. */
  async fileExists(path: string): Promise<boolean> {
    const full = this.resolve(path)
    try {
      return (await stat(full)).isFile()
    } catch {
      return false
    }
  }

  async get(path: string): Promise<string> {
    const full = this.resolve(path)
    await this.statOrThrow(path, full)
    return readFile(full, 'utf8')
  }

  async getBytes(path: string): Promise<Uint8Array> {
    const full = this.resolve(path)
    await this.statOrThrow(path, full)
    return new Uint8Array(await readFile(full))
  }

  async readStream(path: string): Promise<ReadableStream<Uint8Array>> {
    const full = this.resolve(path)
    await this.statOrThrow(path, full)
    return Readable.toWeb(createReadStream(full)) as ReadableStream<Uint8Array>
  }

  async put(path: string, contents: string | Uint8Array | ReadableStream<Uint8Array>, options?: PutOptions): Promise<boolean> {
    const full = this.resolve(path)
    await mkdir(dirname(full), { recursive: true })
    if (contents instanceof ReadableStream) {
      await pipeline(Readable.fromWeb(contents as never), createWriteStream(full))
    } else {
      await writeFile(full, contents)
    }
    await this.applyVisibility(full, options?.visibility, 'file')
    return true
  }

  async putFile(directory: string, file: UploadedFile, options?: PutOptions): Promise<string> {
    return this.putFileAs(directory, file, uniqueFileName(file.extension()), options)
  }

  async putFileAs(directory: string, file: UploadedFile, name: string, options?: PutOptions): Promise<string> {
    const path = joinDiskPath(directory, name)
    const bytes = new Uint8Array(await file.arrayBuffer())
    await this.put(path, bytes, options)
    return path
  }

  async delete(paths: string | string[]): Promise<boolean> {
    for (const path of Array.isArray(paths) ? paths : [paths]) {
      await rm(this.resolve(path), { force: true })
    }
    return true
  }

  async copy(from: string, to: string): Promise<boolean> {
    const fromFull = this.resolve(from)
    const toFull = this.resolve(to)
    await this.statOrThrow(from, fromFull)
    await mkdir(dirname(toFull), { recursive: true })
    await copyFile(fromFull, toFull)
    return true
  }

  async move(from: string, to: string): Promise<boolean> {
    const fromFull = this.resolve(from)
    const toFull = this.resolve(to)
    await this.statOrThrow(from, fromFull)
    await mkdir(dirname(toFull), { recursive: true })
    try {
      await rename(fromFull, toFull)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EXDEV') throw error
      await copyFile(fromFull, toFull)
      await rm(fromFull, { force: true })
    }
    return true
  }

  async size(path: string): Promise<number> {
    const full = this.resolve(path)
    return (await this.statOrThrow(path, full)).size
  }

  async lastModified(path: string): Promise<Date> {
    const full = this.resolve(path)
    return (await this.statOrThrow(path, full)).mtime
  }

  async mimeType(path: string): Promise<string | undefined> {
    const full = this.resolve(path)
    await this.statOrThrow(path, full)
    return mimeFromExtension(extname(full))
  }

  url(path: string): string {
    if (!this.config.url) throw new UnsupportedOperationError('url', 'this disk has no "url" configured')
    return `${this.config.url.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`
  }

  /** A link to the disk's `storage.<disk>` route, signed over its path and query, that works until `expiresAt`. */
  async temporaryUrl(path: string, expiresAt: Date): Promise<string> {
    if (this.config.serve !== true || this.disk === undefined) {
      throw new UnsupportedOperationError('temporaryUrl', 'this local disk is not served: set serve: true on it in config/filesystems.ts')
    }
    const urls = app(UrlGenerator)
    return urls.to(urls.temporarySignedRoute(`storage.${this.disk}`, expiresAt, { path }, false))
  }

  async files(directory = '', recursive = false): Promise<string[]> {
    return this.walk(directory, recursive, 'file')
  }

  async directories(directory = '', recursive = false): Promise<string[]> {
    return this.walk(directory, recursive, 'directory')
  }

  async makeDirectory(path: string): Promise<boolean> {
    const full = this.resolve(path)
    await mkdir(full, { recursive: true })
    await this.applyVisibility(full, this.config.visibility, 'directory')
    return true
  }

  async deleteDirectory(path: string): Promise<boolean> {
    await rm(this.resolve(path), { recursive: true, force: true })
    return true
  }

  path(path: string): string {
    return this.resolve(path)
  }

  private async walk(directory: string, recursive: boolean, want: 'file' | 'directory'): Promise<string[]> {
    const full = this.resolve(directory)
    let entries: Dirent[]
    try {
      entries = await readdir(full, { withFileTypes: true })
    } catch {
      return []
    }
    const results: string[] = []
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = joinDiskPath(directory, entry.name)
      if (entry.isDirectory()) {
        if (want === 'directory') results.push(rel)
        if (recursive) results.push(...(await this.walk(rel, recursive, want)))
      } else if (want === 'file') {
        results.push(rel)
      }
    }
    return results
  }

  private async applyVisibility(full: string, visibility: 'public' | 'private' | undefined, kind: 'file' | 'directory'): Promise<void> {
    const resolved = visibility ?? this.config.visibility
    if (!resolved) return
    const mode = (kind === 'file' ? FILE_MODE : DIR_MODE)[resolved]
    await chmod(full, mode)
  }
}
