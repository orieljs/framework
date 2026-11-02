import type { BlobClientLike } from '@orieljs/filesystem'

const BASE = 'https://store.public.blob.vercel-storage.com'
/** A blob's public URL, each path segment encoded as Vercel's are. */
const urlOf = (pathname: string) => `${BASE}/${pathname.split('/').map(encodeURIComponent).join('/')}`

interface StoredBlob {
  bytes: Uint8Array
  contentType: string
  uploadedAt: Date
}

function notFound(): Error {
  const error = new Error('Vercel Blob: The requested blob does not exist')
  error.name = 'BlobNotFoundError'
  return error
}

async function toBytes(body: string | Uint8Array | ReadableStream<Uint8Array>): Promise<Uint8Array> {
  if (typeof body === 'string') return new TextEncoder().encode(body)
  if (body instanceof Uint8Array) return body
  return new Uint8Array(await new Response(body).arrayBuffer())
}

/**
 * An in-memory Vercel Blob store with the behaviour the driver relies on: `head` throws `BlobNotFoundError`, `list`
 * pages at `limit` (1,000 by default) with a cursor and folds folders (`prefix/name/`) in `folded` mode, and `fetch`
 * serves a blob's public URL. Real Blob is never touched in tests.
 */
export class FakeBlobClient implements BlobClientLike {
  readonly blobs = new Map<string, StoredBlob>()

  async put(pathname: string, body: string | Uint8Array | ReadableStream<Uint8Array>, options: { contentType?: string }) {
    this.blobs.set(pathname, { bytes: await toBytes(body), contentType: options.contentType ?? 'application/octet-stream', uploadedAt: new Date() })
    return { url: urlOf(pathname), pathname }
  }

  async head(pathname: string) {
    const blob = this.blobs.get(pathname)
    if (blob === undefined) throw notFound()
    return { url: urlOf(pathname), pathname, size: blob.bytes.byteLength, uploadedAt: blob.uploadedAt, contentType: blob.contentType }
  }

  async del(pathnames: string[]) {
    for (const pathname of pathnames) this.blobs.delete(pathname)
  }

  async list(options: { prefix?: string; cursor?: string; mode?: 'expanded' | 'folded'; limit?: number }) {
    const prefix = options.prefix ?? ''
    const limit = options.limit ?? 1000
    const entries: { pathname?: string; folder?: string }[] = []
    const folders = new Set<string>()
    for (const pathname of [...this.blobs.keys()].filter((key) => key.startsWith(prefix)).sort()) {
      const rest = pathname.slice(prefix.length)
      const slash = rest.indexOf('/')
      if (options.mode === 'folded' && slash !== -1) {
        const folder = `${prefix}${rest.slice(0, slash + 1)}`
        if (!folders.has(folder)) entries.push({ folder })
        folders.add(folder)
      } else {
        entries.push({ pathname })
      }
    }
    const start = Number(options.cursor ?? 0)
    const page = entries.slice(start, start + limit)
    const hasMore = start + limit < entries.length
    return {
      blobs: page.filter((entry) => entry.pathname !== undefined).map((entry) => ({ pathname: entry.pathname!, url: urlOf(entry.pathname!) })),
      ...(options.mode === 'folded' ? { folders: page.filter((entry) => entry.folder !== undefined).map((entry) => entry.folder!) } : {}),
      cursor: hasMore ? String(start + limit) : undefined,
      hasMore,
    }
  }

  async copy(from: string, to: string) {
    const blob = this.blobs.get(from)
    if (blob === undefined) throw notFound()
    this.blobs.set(to, { ...blob, uploadedAt: new Date() })
    return { url: urlOf(to) }
  }

  async fetch(url: string): Promise<Response> {
    const blob = this.blobs.get(decodeURIComponent(new URL(url).pathname.slice(1)))
    return blob === undefined ? new Response('Not found', { status: 404 }) : new Response(blob.bytes, { headers: { 'content-type': blob.contentType } })
  }
}
