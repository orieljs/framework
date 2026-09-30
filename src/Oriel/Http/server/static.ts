import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { relative, resolve, sep } from 'node:path'
import { mimeFromExtension } from '../mime'

/**
 * Source files and dotfiles in public/ are never served (public/index.ts is the entry point, not an asset).
 * Tested on every segment of the resolved path, so trailing slashes and dot segments can't hide a name.
 * Names ending in a dot or a space are refused too, since Windows strips those when it opens the file.
 */
const HIDDEN_SEGMENT = /^\.|\.(ts|tsx|mts|cts)$|[. ]$/i

/**
 * Laravel's server.php for `artisan serve`: a GET or HEAD for a file that exists under public/ is answered
 * with that file, so the built Vite assets (public/build) and other public files work without a web server.
 * Anything else (directories, missing files, other methods) returns undefined and goes to the application.
 */
export async function servePublicFile(publicPath: string, request: Request): Promise<Response | undefined> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return undefined
  let pathname: string
  try {
    pathname = decodeURIComponent(new URL(request.url).pathname)
  } catch {
    return undefined
  }
  if (pathname === '/' || pathname.includes('\0')) return undefined
  const root = resolve(publicPath)
  const file = resolve(root, `.${pathname}`)
  if (!file.startsWith(root + sep)) return undefined
  if (relative(root, file).split(/[\\/]/).some((segment) => HIDDEN_SEGMENT.test(segment))) return undefined
  const info = await stat(file).catch(() => undefined)
  if (info === undefined || !info.isFile()) return undefined

  const type = mimeFromExtension(file)
  const headers = new Headers({
    'content-type': type.startsWith('text/') || type === 'application/json' ? `${type}; charset=utf-8` : type,
    'content-length': String(info.size),
    'last-modified': info.mtime.toUTCString(),
  })
  // Vite's hashed build output never changes under the same name.
  if (pathname.startsWith('/build/assets/')) headers.set('cache-control', 'public, max-age=31536000, immutable')
  if (request.method === 'HEAD') return new Response(null, { status: 200, headers })
  const body = Readable.toWeb(createReadStream(file)) as unknown as ReadableStream<Uint8Array>
  return new Response(body, { status: 200, headers })
}
