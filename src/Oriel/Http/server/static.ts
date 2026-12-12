import { readdirSync, statSync, type Stats } from 'node:fs'
import { relative, resolve, sep } from 'node:path'
import type { RequestSource } from '@orieljs/contracts'
import { HttpResponse, isPublicAsset, ResponseHeaders } from '@orieljs/support'
import { mimeFromExtension } from '../mime'
import { webSource } from '../webSource'

/** One server's public folder: the file a request names, when it's one to send as it is. */
export interface PublicFiles {
  serve(source: RequestSource): Promise<HttpResponse | undefined>
}

/** In production, how long public/'s top-level names are kept before they're read again (ms). */
const LISTING_MS = 1000

/** The file under `root` a GET or HEAD names, when it may be served; undefined for anything else. */
function namedFile(root: string, source: RequestSource): { file: string; pathname: string } | undefined {
  if (source.method !== 'GET' && source.method !== 'HEAD') return undefined
  let pathname: string
  try {
    // Concatenated, as IncomingRequest does: a target such as '//evil.com/x' stays a path on this host.
    const target = source.target.startsWith('/') ? source.target : `/${source.target}`
    pathname = decodeURIComponent(new URL(`http://localhost${target}`).pathname)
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

/**
 * The first segment of a request's path as plainly written ('build' for '/build/app.js?v=2'), or undefined when it
 * isn't plain (empty, '.' or '..', percent-encoded, a backslash): such a path takes the full check.
 */
function plainFirstSegment(target: string): string | undefined {
  let end = 1
  while (end < target.length && target[end] !== '/' && target[end] !== '?' && target[end] !== '#') end++
  const segment = target.slice(1, end)
  if (target[0] !== '/' || segment === '' || segment === '.' || segment === '..' || /[%\\]/.test(segment)) return undefined
  return segment
}

function fileResponse(file: string, info: Stats, pathname: string, method: string): HttpResponse {
  const type = mimeFromExtension(file)
  const headers = new ResponseHeaders({
    'content-type': type.startsWith('text/') || type === 'application/json' ? `${type}; charset=utf-8` : type,
    'content-length': String(info.size),
    'last-modified': info.mtime.toUTCString(),
  })
  // Vite's hashed build output never changes under the same name.
  if (pathname.startsWith('/build/assets/')) headers.set('cache-control', 'public, max-age=31536000, immutable')
  // The file is opened only when the server writes it; a HEAD never opens it.
  return new HttpResponse(method === 'HEAD' ? null : { kind: 'file', path: file, size: info.size }, { status: 200, headers })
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
    async serve(source) {
      if (source.method !== 'GET' && source.method !== 'HEAD') return undefined
      if (!options.live()) {
        // Most requests are the app's: a first segment that is no top-level public name goes to it with no more work.
        const first = plainFirstSegment(source.target)
        if (first !== undefined && !topLevel().has(first)) return undefined
      }
      const named = namedFile(root, source)
      if (named === undefined) return undefined
      if (!options.live() && !topLevel().has(relative(root, named.file).split(sep)[0]!)) return undefined
      const info = statSync(named.file, { throwIfNoEntry: false })
      if (info === undefined || !info.isFile()) return undefined
      return fileResponse(named.file, info, named.pathname, source.method)
    },
  }
}

/** One request's public file, checked live on the file system (publicFiles() is the server's, made once). */
export async function servePublicFile(publicPath: string, request: Request): Promise<Response | undefined> {
  return (await publicFiles(publicPath, { live: () => true }).serve(webSource(request)))?.toWeb()
}
