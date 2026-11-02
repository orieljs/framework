import { posix } from 'node:path'
import type { Filesystem, PutOptions, UploadedFile } from '@orieljs/contracts'
import { FileNotFoundError, UnsupportedOperationError } from './errors'
import { mimeFromExtension } from './mime'
import { encodeKey, joinDiskPath, uniqueFileName } from './paths'

type Body = string | Uint8Array | ReadableStream<Uint8Array>
type CreateOptions = { access: 'public'; addRandomSuffix: false; allowOverwrite: true }

/** The subset of `@vercel/blob` this driver calls (`vercelBlobClient()` wraps the SDK; a test fake implements it). */
export interface BlobClientLike {
  put(pathname: string, body: Body, options: CreateOptions & { contentType?: string }): Promise<{ url: string; pathname: string }>
  head(pathname: string): Promise<{ url: string; pathname: string; size: number; uploadedAt: Date; contentType: string }>
  del(pathnames: string[]): Promise<void>
  list(options: { prefix?: string; cursor?: string; mode?: 'expanded' | 'folded'; limit?: number }): Promise<{
    blobs: { pathname: string; url: string }[]
    folders?: string[]
    cursor?: string
    hasMore: boolean
  }>
  copy(from: string, to: string, options: CreateOptions): Promise<{ url: string }>
  fetch(url: string): Promise<Response>
}

export interface VercelBlobDiskConfig {
  /** The store's read-write token. Default: `BLOB_READ_WRITE_TOKEN`, which Vercel sets when a store is connected. */
  token?: string
  /** Public base URL for `url()`. Default: the store's, from the token. */
  url?: string
  /** A folder every path is kept under (e.g. `preview`, so previews stay apart from production). */
  root?: string
  /** Vercel Blob stores here are public; `private` is refused. */
  visibility?: 'public' | 'private'
}

/** `https://<storeId>.public.blob.vercel-storage.com`, read from a `vercel_blob_rw_<storeId>_<secret>` token. */
export function blobStoreUrl(token: string | undefined): string | undefined {
  const match = /^vercel_blob_rw_([A-Za-z0-9]+)_/.exec(token ?? '')
  return match === null ? undefined : `https://${match[1]!.toLowerCase()}.public.blob.vercel-storage.com`
}

const CREATE: CreateOptions = { access: 'public', addRandomSuffix: false, allowOverwrite: true }
const isNotFound = (error: unknown): boolean => (error as { name?: string }).name === 'BlobNotFoundError'

/**
 * The `vercel-blob` disk: files in a public Vercel Blob store, which outlive a Vercel function. Every operation is a
 * Blob API call through the injected client. Blob has no real folders: they exist through the files in them.
 */
export class VercelBlobFilesystem implements Filesystem {
  private readonly root: string

  constructor(
    private readonly client: BlobClientLike,
    private readonly config: VercelBlobDiskConfig,
  ) {
    if (config.visibility === 'private') throw new UnsupportedOperationError('visibility', 'Vercel Blob disks are public')
    this.root = (config.root ?? '').replace(/^\/+|\/+$/g, '')
  }

  /** The pathname in the store: the disk's root, then the path. */
  private key(path: string): string {
    return joinDiskPath(this.root, path.replace(/^\/+/, ''))
  }

  /** A store pathname back to the disk's path. */
  private unroot(pathname: string): string {
    return this.root === '' ? pathname : pathname.slice(this.root.length + 1)
  }

  private async head(path: string) {
    try {
      return await this.client.head(this.key(path))
    } catch (error) {
      if (isNotFound(error)) throw new FileNotFoundError(path)
      throw error
    }
  }

  async exists(path: string): Promise<boolean> {
    try {
      await this.head(path)
      return true
    } catch (error) {
      if (error instanceof FileNotFoundError) return false
      throw error
    }
  }

  async missing(path: string): Promise<boolean> {
    return !(await this.exists(path))
  }

  private async read(path: string): Promise<Response> {
    const response = await this.client.fetch((await this.head(path)).url)
    if (response.status === 404) throw new FileNotFoundError(path)
    if (!response.ok) throw new Error(`Vercel Blob answered ${response.status} reading ${path}`)
    return response
  }

  async get(path: string): Promise<string> {
    return (await this.read(path)).text()
  }

  async getBytes(path: string): Promise<Uint8Array> {
    return new Uint8Array(await (await this.read(path)).arrayBuffer())
  }

  async readStream(path: string): Promise<ReadableStream<Uint8Array>> {
    const body = (await this.read(path)).body
    return body ?? new ReadableStream<Uint8Array>({ start: (controller) => controller.close() })
  }

  async put(path: string, contents: Body, options?: PutOptions): Promise<boolean> {
    await this.store(path, contents, options?.mimeType ?? mimeFromExtension(posix.extname(path)), options)
    return true
  }

  async putFile(directory: string, file: UploadedFile, options?: PutOptions): Promise<string> {
    return this.putFileAs(directory, file, uniqueFileName(file.extension()), options)
  }

  /** Sends the upload's own type (its extension()), as the s3 disk does, never the type the client claimed. */
  async putFileAs(directory: string, file: UploadedFile, name: string, options?: PutOptions): Promise<string> {
    const path = joinDiskPath(directory, name)
    await this.store(path, new Uint8Array(await file.arrayBuffer()), options?.mimeType ?? mimeFromExtension(file.extension()), options)
    return path
  }

  private async store(path: string, body: Body, contentType: string | undefined, options?: PutOptions): Promise<void> {
    if (options?.visibility === 'private') throw new UnsupportedOperationError('put', 'Vercel Blob disks are public')
    await this.client.put(this.key(path), body, { ...CREATE, ...(contentType === undefined ? {} : { contentType }) })
  }

  async delete(paths: string | string[]): Promise<boolean> {
    const list = Array.isArray(paths) ? paths : [paths]
    if (list.length > 0) await this.client.del(list.map((path) => this.key(path)))
    return true
  }

  async copy(from: string, to: string): Promise<boolean> {
    try {
      await this.client.copy(this.key(from), this.key(to), CREATE)
    } catch (error) {
      if (isNotFound(error)) throw new FileNotFoundError(from)
      throw error
    }
    return true
  }

  async move(from: string, to: string): Promise<boolean> {
    await this.copy(from, to)
    await this.delete(from)
    return true
  }

  async size(path: string): Promise<number> {
    return (await this.head(path)).size
  }

  async lastModified(path: string): Promise<Date> {
    return new Date((await this.head(path)).uploadedAt)
  }

  async mimeType(path: string): Promise<string | undefined> {
    return (await this.head(path)).contentType || undefined
  }

  url(path: string): string {
    const base = this.config.url ?? blobStoreUrl(this.config.token)
    if (base === undefined) throw new UnsupportedOperationError('url', 'set the disk\'s token (BLOB_READ_WRITE_TOKEN) or its url')
    return `${base.replace(/\/+$/, '')}/${encodeKey(this.key(path))}`
  }

  /** A public store's files need no signature: the public URL. */
  async temporaryUrl(path: string, _expiresAt: Date): Promise<string> {
    return this.url(path)
  }

  async files(directory = '', recursive = false): Promise<string[]> {
    const { blobs } = await this.list(directory, recursive)
    return blobs.map((pathname) => this.unroot(pathname)).sort()
  }

  async directories(directory = '', recursive = false): Promise<string[]> {
    if (!recursive) return (await this.list(directory, false)).folders.map((folder) => this.unroot(folder.replace(/\/+$/, ''))).sort()
    const found = new Set<string>()
    const start = this.key(directory).replace(/\/+$/, '')
    for (const pathname of (await this.list(directory, true)).blobs) {
      const parts = pathname.split('/').slice(0, -1)
      for (let i = 1; i <= parts.length; i++) {
        const folder = parts.slice(0, i).join('/')
        if (folder.length > start.length && (start === '' || folder.startsWith(`${start}/`))) found.add(this.unroot(folder))
      }
    }
    return [...found].sort()
  }

  /** Blob folders exist through their files, so there's nothing to create. */
  async makeDirectory(_path: string): Promise<boolean> {
    return true
  }

  async deleteDirectory(path: string): Promise<boolean> {
    const { blobs } = await this.list(path, true)
    for (let i = 0; i < blobs.length; i += 1000) await this.client.del(blobs.slice(i, i + 1000))
    return true
  }

  path(_path: string): string {
    throw new UnsupportedOperationError('path', 'vercel-blob disks have no local filesystem path')
  }

  /** Every page of a listing: the store's pathnames, and in folded mode its folders (`prefix/name/`). */
  private async list(directory: string, recursive: boolean): Promise<{ blobs: string[]; folders: string[] }> {
    const base = this.key(directory).replace(/\/+$/, '')
    const prefix = base === '' ? undefined : `${base}/`
    const blobs: string[] = []
    const folders: string[] = []
    let cursor: string | undefined
    do {
      const page = await this.client.list({ prefix, cursor, mode: recursive ? 'expanded' : 'folded' })
      blobs.push(...page.blobs.map((blob) => blob.pathname))
      folders.push(...(page.folders ?? []))
      cursor = page.hasMore ? page.cursor : undefined
    } while (cursor !== undefined)
    return { blobs, folders }
  }
}
