import { copy, del, head, list, put } from '@vercel/blob'
import type { BlobClientLike } from './VercelBlobFilesystem'

/** The SDK's body types take a Buffer, not a bare Uint8Array: the same bytes, without a copy. */
const asBody = (body: string | Uint8Array | ReadableStream<Uint8Array>) =>
  body instanceof Uint8Array && !Buffer.isBuffer(body) ? Buffer.from(body.buffer, body.byteOffset, body.byteLength) : body

/** `@vercel/blob`'s functions with the disk's token, for `VercelBlobFilesystem`. Public blobs are read with `fetch`. */
export function vercelBlobClient(token: string | undefined): BlobClientLike {
  return {
    put: (pathname, body, options) => put(pathname, asBody(body), { ...options, token }),
    head: (pathname) => head(pathname, { token }),
    del: (pathnames) => del(pathnames, { token }),
    list: (options) => list({ ...options, token }),
    copy: (from, to, options) => copy(from, to, { ...options, token }),
    fetch: (url) => fetch(url),
  }
}
