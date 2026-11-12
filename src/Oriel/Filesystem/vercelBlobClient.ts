import { importOptional } from '@orieljs/support'
import type { BlobClientLike } from './VercelBlobFilesystem'

/** The SDK's body types take a Buffer, not a bare Uint8Array: the same bytes, without a copy. */
const asBody = (body: string | Uint8Array | ReadableStream<Uint8Array>) =>
  body instanceof Uint8Array && !Buffer.isBuffer(body) ? Buffer.from(body.buffer, body.byteOffset, body.byteLength) : body

/** The SDK, loaded when a disk is first used: an app that uses no blob disk doesn't install it. */
const blob = () => importOptional('@vercel/blob', 'The blob disk', () => import('@vercel/blob'))

/** `@vercel/blob`'s functions with the disk's token, for `VercelBlobFilesystem`. Public blobs are read with `fetch`. */
export function vercelBlobClient(token: string | undefined): BlobClientLike {
  return {
    put: async (pathname, body, options) => (await blob()).put(pathname, asBody(body), { ...options, token }),
    head: async (pathname) => (await blob()).head(pathname, { token }),
    del: async (pathnames) => (await blob()).del(pathnames, { token }),
    list: async (options) => (await blob()).list({ ...options, token }),
    copy: async (from, to, options) => (await blob()).copy(from, to, { ...options, token }),
    fetch: (url) => fetch(url),
  }
}
