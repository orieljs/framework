import type { S3ClientLike } from '@orieljs/filesystem'

interface StoredObject {
  body: Uint8Array
  contentType?: string
  lastModified: Date
}

function notFound(name = 'NoSuchKey'): Error & { name: string; $metadata: { httpStatusCode: number } } {
  const error = new Error('The specified key does not exist.') as Error & { name: string; $metadata: { httpStatusCode: number } }
  error.name = name
  error.$metadata = { httpStatusCode: 404 }
  return error
}

function toBytes(body: unknown): Uint8Array {
  if (body instanceof Uint8Array) return body
  if (typeof body === 'string') return new TextEncoder().encode(body)
  throw new TypeError('FakeS3Client only accepts string or Uint8Array bodies')
}

function toResponseBody(bytes: Uint8Array) {
  return {
    transformToByteArray: async () => bytes,
    transformToString: async () => new TextDecoder().decode(bytes),
    transformToWebStream: () =>
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes)
          controller.close()
        },
      }),
  }
}

/**
 * An in-memory stand-in for `S3Client`, keyed by bucket+key. Real S3 is never touched in tests.
 *
 * Dispatches on `command.constructor.name` rather than `instanceof` checks against the real Command classes:
 * `S3Filesystem` (in `src/Oriel/Filesystem`, which declares `@aws-sdk/client-s3` as a dependency) constructs the
 * real commands, but this file lives under `tests/`, outside that package's own `node_modules`, so it never
 * imports `@aws-sdk/client-s3` itself — the real Command instances just pass through as `unknown`.
 */
export class FakeS3Client implements S3ClientLike {
  readonly calls: string[] = []
  /** Most entries (objects plus common prefixes) one ListObjectsV2 page returns; lower it to exercise paging. */
  pageSize = 1000
  private readonly objects = new Map<string, StoredObject>()

  private key(bucket: string, key: string): string {
    return `${bucket}/${key}`
  }

  seed(bucket: string, key: string, body: string | Uint8Array, contentType?: string): void {
    this.objects.set(this.key(bucket, key), { body: toBytes(body), contentType, lastModified: new Date() })
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a generic test double standing in for S3Client.send()
  async send(command: any): Promise<unknown> {
    const name = command.constructor.name as string
    const input = command.input as Record<string, unknown>

    if (name === 'PutObjectCommand') {
      this.calls.push('PutObject')
      const { Bucket, Key, Body, ContentType } = input as { Bucket: string; Key: string; Body: unknown; ContentType?: string }
      this.objects.set(this.key(Bucket, Key), { body: toBytes(Body), contentType: ContentType, lastModified: new Date() })
      return {}
    }
    if (name === 'GetObjectCommand') {
      this.calls.push('GetObject')
      const { Bucket, Key } = input as { Bucket: string; Key: string }
      const object = this.objects.get(this.key(Bucket, Key))
      if (!object) throw notFound()
      return { Body: toResponseBody(object.body), ContentType: object.contentType }
    }
    if (name === 'HeadObjectCommand') {
      this.calls.push('HeadObject')
      const { Bucket, Key } = input as { Bucket: string; Key: string }
      const object = this.objects.get(this.key(Bucket, Key))
      if (!object) throw notFound('NotFound')
      return { ContentLength: object.body.byteLength, LastModified: object.lastModified, ContentType: object.contentType }
    }
    if (name === 'DeleteObjectCommand') {
      this.calls.push('DeleteObject')
      const { Bucket, Key } = input as { Bucket: string; Key: string }
      this.objects.delete(this.key(Bucket, Key))
      return {}
    }
    if (name === 'CopyObjectCommand') {
      this.calls.push('CopyObject')
      const { Bucket, Key, CopySource } = input as { Bucket: string; Key: string; CopySource: string }
      const [, ...rest] = CopySource.split('/')
      const sourceKey = decodeURIComponent(rest.join('/'))
      const object = this.objects.get(this.key(Bucket, sourceKey))
      if (!object) throw notFound()
      this.objects.set(this.key(Bucket, Key), { ...object })
      return {}
    }
    if (name === 'ListObjectsV2Command') {
      this.calls.push('ListObjectsV2')
      const {
        Bucket,
        Prefix = '',
        Delimiter,
        MaxKeys,
        ContinuationToken,
      } = input as { Bucket: string; Prefix?: string; Delimiter?: string; MaxKeys?: number; ContinuationToken?: string }
      const keys = [...this.objects.keys()]
        .filter((full) => full.startsWith(`${Bucket}/`))
        .map((full) => full.slice(Bucket.length + 1))
        .filter((key) => key.startsWith(Prefix))
      // Like S3: entries in key order, objects and common prefixes together counting towards the page size.
      const entries = new Map<string, 'object' | 'prefix'>()
      for (const key of keys) {
        const slash = Delimiter ? key.slice(Prefix.length).indexOf(Delimiter) : -1
        if (slash === -1) entries.set(key, 'object')
        else entries.set(`${Prefix}${key.slice(Prefix.length, Prefix.length + slash + 1)}`, 'prefix')
      }
      const sorted = [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      const start = ContinuationToken ? Number(ContinuationToken) : 0
      const end = start + Math.min(MaxKeys ?? this.pageSize, this.pageSize)
      const page = sorted.slice(start, end)
      const isTruncated = end < sorted.length
      return {
        Contents: page.filter(([, kind]) => kind === 'object').map(([Key]) => ({ Key })),
        CommonPrefixes: Delimiter ? page.filter(([, kind]) => kind === 'prefix').map(([Prefix]) => ({ Prefix })) : undefined,
        IsTruncated: isTruncated,
        NextContinuationToken: isTruncated ? String(end) : undefined,
      }
    }
    throw new Error(`FakeS3Client: unsupported command ${name}`)
  }
}
