import { createReadStream, readdirSync, statSync, type Stats } from 'node:fs'
import { Readable } from 'node:stream'
import { relative, resolve, sep } from 'node:path'
import { isPublicAsset } from '@orieljs/support'
import { mimeFromExtension } from '../mime'

/** One server's public folder: the file a request names, when it's one to send as it is. */
export interface PublicFiles {
  serve(request: Request): Promise<Response | undefined>
}

/** In production, how long public/'s top-level names are kept before they're read again (ms). */
const LISTING_MS = 1000

/** The file under `root` a GET or HEAD names, when it may be served; undefined for anything else. */
function namedFile(root: string, request: Request): { file: string; pathname: string } | undefined {
  if (request.method !== 'GET' && request.method !== 'HEAD') return undefined
  let pathname: string
  try {
    pathname = decodeURIComponent(new URL(request.url).pathname)
  } catch {
    return undefined
  }
  if (pathname === '/' || pathname.includes('\0')) return undefined
  const file = resolve(root, `.${pathname}`)
  if (!file.startsWith(root + sep)) return undefined
  // Tested on the resolved path, so trailing slashes and dot segments can't hide a name (isPublicAsset).
  if (!isPublicAsset(relative(root, file))) return undefined
  return { file, pathname }
}

function fileResponse(file: string, info: Stats, pathname: string, method: string): Response {
  const type = mimeFromExtension(file)
  const headers = new Headers({
    'content-type': type.startsWith('text/') || type === 'application/json' ? `${type}; charset=utf-8` : type,
    'content-length': String(info.size),
    'last-modified': info.mtime.toUTCString(),
  })
  // Vite's hashed build output never changes under the same name.
  if (pathname.startsWith('/build/assets/')) headers.set('cache-control', 'public, max-age=31536000, immutable')
  if (method === 'HEAD') return new Response(null, { status: 200, headers })
  const body = Readable.toWeb(createReadStream(file)) as unknown as ReadableStream<Uint8Array>
  return new Response(body, { status: 200, headers })
}

/**
 * Laravel's server.php for `artisan serve`, made once per server: a GET or HEAD for a file that exists under public/
 * is answered with that file, so the built Vite assets (public/build) and other public files work without a web server.
 * Anything else (directories, missing files, other methods) returns undefined and goes to the application. A missing
 * file costs no error. While `live()` is false (production), public/'s top-level names are read at most once a second,
 * and a path whose first segment isn't among them goes to the app with no file-system call; a path inside a listed
 * folder (public/build, public/storage) is checked at once, so a file written there is found at once.
 */
export function publicFiles(publicPath: string, options: { live: () => boolean }): PublicFiles {
  const root = resolve(publicPath)
  let listing: { at: number; names: Set<string> } | undefined
  const topLevel = (): Set<string> => {
    const now = Date.now()
    if (listing === undefined || now - listing.at >= LISTING_MS) {
      let names: string[]
      try {
        names = readdirSync(root)
      } catch {
        names = []
      }
      listing = { at: now, names: new Set(names) }
    }
    return listing.names
  }
  return {
    async serve(request) {
      const named = namedFile(root, request)
      if (named === undefined) return undefined
      if (!options.live() && !topLevel().has(relative(root, named.file).split(sep)[0]!)) return undefined
      const info = statSync(named.file, { throwIfNoEntry: false })
      if (info === undefined || !info.isFile()) return undefined
      return fileResponse(named.file, info, named.pathname, request.method)
    },
  }
}

/** One request's public file, checked live on the file system (publicFiles() is the server's, made once). */
export async function servePublicFile(publicPath: string, request: Request): Promise<Response | undefined> {
  return publicFiles(publicPath, { live: () => true }).serve(request)
}
