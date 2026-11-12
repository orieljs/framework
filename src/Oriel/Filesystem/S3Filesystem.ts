import { posix } from 'node:path'
import type { CommonPrefix, ListObjectsV2CommandOutput, S3ServiceException, _Object as S3Object } from '@aws-sdk/client-s3'
import type { Filesystem, PutOptions, UploadedFile } from '@orieljs/contracts'
import { importOptional } from '@orieljs/support'
import { FileNotFoundError, UnsupportedOperationError } from './errors'
import { mimeFromExtension } from './mime'
import { encodeKey, joinDiskPath, uniqueFileName } from './paths'

/** The SDK, loaded when a disk is first used: an app that uses no s3 disk doesn't install it. */
const loadSdk = () => importOptional('@aws-sdk/client-s3', 'The s3 disk', () => import('@aws-sdk/client-s3'))

type S3Command = 'CopyObjectCommand' | 'DeleteObjectCommand' | 'GetObjectCommand' | 'HeadObjectCommand' | 'ListObjectsV2Command' | 'PutObjectCommand'

/** The subset of `S3Client` this driver needs. A test fake only has to implement `send()`. */
export interface S3ClientLike {
  send(command: unknown): Promise<unknown>
}

export interface S3DiskConfig {
  bucket: string
  /** The bucket's region, for `url()`'s host. Default: us-east-1, as the client's. */
  region?: string
  /** Public base URL for `url()`, e.g. a CloudFront domain. Falls back to the S3 virtual-hosted URL. */
  url?: string
  endpoint?: string
  usePathStyleEndpoint?: boolean
}

const isNotFound = (error: unknown): boolean => {
  const name = (error as { name?: string }).name
  const status = (error as S3ServiceException).$metadata?.httpStatusCode
  return name === 'NotFound' || name === 'NoSuchKey' || status === 404
}

async function readBody(body: unknown): Promise<Uint8Array> {
  return (await (body as { transformToByteArray(): Promise<Uint8Array> }).transformToByteArray()) ?? new Uint8Array()
}

async function collectStream(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    total += value.byteLength
  }
  const result = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    result.set(chunk, offset)
    offset += chunk.byteLength
  }
  return result
}

/** The `s3` disk driver. Every operation is a single S3 API call through the injected client. */
export class S3Filesystem implements Filesystem {
  #client: Promise<S3ClientLike> | undefined

  /** `client` is the client, or what builds it on the first operation. */
  constructor(
    private readonly client: S3ClientLike | (() => Promise<S3ClientLike>),
    private readonly config: S3DiskConfig,
  ) {}

  private resolveClient(): Promise<S3ClientLike> {
    const { client } = this
    return (this.#client ??= typeof client === 'function' ? client() : Promise.resolve(client))
  }

  private async send(command: S3Command, input: Record<string, unknown>): Promise<unknown> {
    const sdk = await loadSdk()
    return (await this.resolveClient()).send(new (sdk[command] as unknown as new (input: Record<string, unknown>) => unknown)(input))
  }

  private async head(key: string) {
    return (await this.send('HeadObjectCommand', { Bucket: this.config.bucket, Key: key })) as {
      ContentLength?: number
      LastModified?: Date
      ContentType?: string
    }
  }

  async exists(path: string): Promise<boolean> {
    try {
      await this.head(path)
      return true
    } catch (error) {
      if (isNotFound(error)) return false
      throw error
    }
  }

  async missing(path: string): Promise<boolean> {
    return !(await this.exists(path))
  }

  private async getObject(path: string) {
    try {
      return (await this.send('GetObjectCommand', { Bucket: this.config.bucket, Key: path })) as { Body?: unknown }
    } catch (error) {
      if (isNotFound(error)) throw new FileNotFoundError(path)
      throw error
    }
  }

  async get(path: string): Promise<string> {
    const response = await this.getObject(path)
    return new TextDecoder().decode(await readBody(response.Body))
  }

  async getBytes(path: string): Promise<Uint8Array> {
    const response = await this.getObject(path)
    return readBody(response.Body)
  }

  async readStream(path: string): Promise<ReadableStream<Uint8Array>> {
    const response = await this.getObject(path)
    return (response.Body as { transformToWebStream(): ReadableStream<Uint8Array> }).transformToWebStream()
  }

  /** Sends the type of the path when the options name none (Laravel's S3 adapter detects one too). */
  async put(path: string, contents: string | Uint8Array | ReadableStream<Uint8Array>, options?: PutOptions): Promise<boolean> {
    const body = contents instanceof ReadableStream ? await collectStream(contents) : contents
    await this.putObject(path, body, options?.mimeType ?? mimeFromExtension(posix.extname(path)), options)
    return true
  }

  async putFile(directory: string, file: UploadedFile, options?: PutOptions): Promise<string> {
    return this.putFileAs(directory, file, uniqueFileName(file.extension()), options)
  }

  /**
   * Sends the upload's own type: its extension(), which follows what a request upload's bytes show (the client's claim
   * counts only where extension() keeps it). Never the MIME type the client sent as such, nor the name it is stored
   * under (an app may name it after the client's file name): S3, or a CDN in front of it, serves the object with this
   * type. An upload of no known type is sent with none (served as binary).
   */
  async putFileAs(directory: string, file: UploadedFile, name: string, options?: PutOptions): Promise<string> {
    const path = joinDiskPath(directory, name)
    await this.putObject(path, new Uint8Array(await file.arrayBuffer()), options?.mimeType ?? mimeFromExtension(file.extension()), options)
    return path
  }

  private async putObject(path: string, body: string | Uint8Array, contentType: string | undefined, options?: PutOptions): Promise<void> {
    await this.send('PutObjectCommand', {
      Bucket: this.config.bucket,
      Key: path,
      Body: body,
      ContentType: contentType,
      ACL: options?.visibility === 'public' ? 'public-read' : undefined,
    })
  }

  async delete(paths: string | string[]): Promise<boolean> {
    for (const path of Array.isArray(paths) ? paths : [paths]) {
      await this.send('DeleteObjectCommand', { Bucket: this.config.bucket, Key: path })
    }
    return true
  }

  async copy(from: string, to: string): Promise<boolean> {
    try {
      await this.send('CopyObjectCommand', { Bucket: this.config.bucket, Key: to, CopySource: `${this.config.bucket}/${encodeURIComponent(from)}` })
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
    try {
      return (await this.head(path)).ContentLength ?? 0
    } catch (error) {
      if (isNotFound(error)) throw new FileNotFoundError(path)
      throw error
    }
  }

  async lastModified(path: string): Promise<Date> {
    try {
      const modified = (await this.head(path)).LastModified
      if (!modified) throw new FileNotFoundError(path)
      return modified
    } catch (error) {
      if (isNotFound(error)) throw new FileNotFoundError(path)
      throw error
    }
  }

  async mimeType(path: string): Promise<string | undefined> {
    try {
      return (await this.head(path)).ContentType
    } catch (error) {
      if (isNotFound(error)) throw new FileNotFoundError(path)
      throw error
    }
  }

  /**
   * The object's public URL, as the SDK builds it (Flysystem's getObjectUrl()): the key encoded, on the configured
   * `url`, else on the endpoint or the region's S3 host, with the bucket as a subdomain or, path-style, in the path.
   * Laravel leaves the key unencoded on a configured `url`; here it is encoded there too. Only the join onto a
   * configured `url` trims a leading slash, as Laravel does; elsewhere the key is kept as `put()` stores it.
   */
  url(path: string): string {
    if (this.config.url) return `${this.config.url.replace(/\/+$/, '')}/${encodeKey(path.replace(/^\/+/, ''))}`
    const key = encodeKey(path)
    const endpoint = (this.config.endpoint ?? `https://s3.${this.config.region ?? 'us-east-1'}.amazonaws.com`).replace(/\/+$/, '')
    return this.config.usePathStyleEndpoint
      ? `${endpoint}/${this.config.bucket}/${key}`
      : `${endpoint.replace(/^https?:\/\//, (proto) => `${proto}${this.config.bucket}.`)}/${key}`
  }

  async temporaryUrl(path: string, expiresAt: Date): Promise<string> {
    const { GetObjectCommand } = await loadSdk()
    const { getSignedUrl } = await importOptional('@aws-sdk/s3-request-presigner', "The s3 disk's temporaryUrl()", () => import('@aws-sdk/s3-request-presigner'))
    const command = new GetObjectCommand({ Bucket: this.config.bucket, Key: path })
    const expiresIn = Math.max(1, Math.round((expiresAt.getTime() - Date.now()) / 1000))
    return getSignedUrl((await this.resolveClient()) as never, command, { expiresIn })
  }

  async files(directory = '', recursive = false): Promise<string[]> {
    const { objects } = await this.list(directory, recursive)
    return objects.filter((key) => !key.endsWith('/')).sort()
  }

  async directories(directory = '', recursive = false): Promise<string[]> {
    const { prefixes } = await this.list(directory, recursive)
    return [...prefixes].sort()
  }

  async makeDirectory(path: string): Promise<boolean> {
    const key = path.endsWith('/') ? path : `${path}/`
    await this.send('PutObjectCommand', { Bucket: this.config.bucket, Key: key, Body: new Uint8Array() })
    return true
  }

  async deleteDirectory(path: string): Promise<boolean> {
    const prefix = path === '' ? '' : path.endsWith('/') ? path : `${path}/`
    const keys = await this.listAllKeys(prefix)
    for (const key of keys) await this.send('DeleteObjectCommand', { Bucket: this.config.bucket, Key: key })
    return true
  }

  path(_path: string): string {
    throw new UnsupportedOperationError('path', 's3 disks have no local filesystem path')
  }

  private async listAllKeys(prefix: string): Promise<string[]> {
    const keys: string[] = []
    let continuationToken: string | undefined
    do {
      const page = (await this.send('ListObjectsV2Command', { Bucket: this.config.bucket, Prefix: prefix, ContinuationToken: continuationToken })) as ListObjectsV2CommandOutput
      for (const object of page.Contents ?? []) if (object.Key) keys.push(object.Key)
      continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined
    } while (continuationToken)
    return keys
  }

  /**
   * Non-recursive: every ListObjectsV2 page with a `/` delimiter (Contents = files, CommonPrefixes =
   * subdirectories), following the continuation token until the listing is complete.
   */
  private async list(directory: string, recursive: boolean): Promise<{ objects: string[]; prefixes: string[] }> {
    const prefix = directory === '' ? '' : directory.endsWith('/') ? directory : `${directory}/`
    if (!recursive) {
      const objects: string[] = []
      const prefixes: string[] = []
      let continuationToken: string | undefined
      do {
        const page = (await this.send('ListObjectsV2Command', { Bucket: this.config.bucket, Prefix: prefix, Delimiter: '/', ContinuationToken: continuationToken })) as ListObjectsV2CommandOutput
        for (const key of (page.Contents ?? []).map((o: S3Object) => o.Key)) if (key && key !== prefix) objects.push(key)
        for (const p of (page.CommonPrefixes ?? []).map((c: CommonPrefix) => c.Prefix)) if (p) prefixes.push(p.replace(/\/$/, ''))
        continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined
      } while (continuationToken)
      return { objects, prefixes }
    }
    const allKeys = await this.listAllKeys(prefix)
    const objects = allKeys.filter((key) => key !== prefix)
    const dirs = new Set<string>()
    for (const key of allKeys) {
      const rest = key.slice(prefix.length)
      const segments = rest.split('/').slice(0, -1)
      let built = prefix
      for (const segment of segments) {
        built += `${segment}/`
        dirs.add(built.replace(/\/$/, ''))
      }
    }
    return { objects, prefixes: [...dirs] }
  }
}
