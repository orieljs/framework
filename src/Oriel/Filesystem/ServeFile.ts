import { basename } from 'node:path'
import {
  ConfigRepository,
  FilesystemManager,
  HttpRequest,
  UrlGenerator,
  type Application,
  type ErrorKind,
  type OrielError,
  type Router,
} from '@orieljs/contracts'
import { app, HttpResponse } from '@orieljs/support'
import { PathTraversalError } from './errors'
import { LocalFilesystem } from './LocalFilesystem'

/** A served file's request that's refused: 403 for a bad signature (404 in production, as Laravel's), 404 for no file. */
export class ServeFileError extends Error implements OrielError {
  readonly kind: ErrorKind = 'Http'
  constructor(readonly status: 403 | 404) {
    super('')
    this.name = 'ServeFileError'
  }
}

/** Laravel 11's ServeFile headers: never cached, and nothing in the file runs (a sandbox with no sources). */
const HEADERS = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  'X-Content-Type-Options': 'nosniff',
}

/** `inline; filename="…"`, with an ASCII fallback and `filename*` when the name needs it. */
function inline(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
  return ascii === name ? `inline; filename="${name}"` : `inline; filename="${ascii}"; filename*=utf-8''${encodeURIComponent(name)}`
}

/**
 * Laravel 11's ServeFile: answers `GET <the disk's URL path, else /storage>/{path}` for a local disk with `serve: true`.
 * A private disk's link needs a valid signature over its path and query, as `temporaryUrl()` makes; a public disk's
 * files need none.
 */
export class ServeFile {
  constructor(
    private readonly disk: string,
    private readonly config: Record<string, unknown>,
    private readonly isProduction: boolean,
  ) {}

  async handle(request: HttpRequest, path: string): Promise<HttpResponse> {
    if (!this.hasValidSignature(request)) throw new ServeFileError(this.isProduction ? 404 : 403)
    const disk = app(FilesystemManager).disk(this.disk)
    try {
      const found = disk instanceof LocalFilesystem ? await disk.fileExists(path) : await disk.exists(path)
      if (!found) throw new ServeFileError(404)
      const [type, size] = await Promise.all([disk.mimeType(path), disk.size(path)])
      const headers = { ...HEADERS, 'Content-Type': type ?? 'application/octet-stream', 'Content-Length': String(size), 'Content-Disposition': inline(basename(path)) }
      // A local file goes out as itself (the server streams it, HEAD never opens it); another disk's as its stream.
      const content = disk instanceof LocalFilesystem ? { kind: 'file' as const, path: disk.path(path), size } : await disk.readStream(path)
      return new HttpResponse(content, { headers })
    } catch (error) {
      if (error instanceof PathTraversalError) throw new ServeFileError(404)
      throw error
    }
  }

  protected hasValidSignature(request: HttpRequest): boolean {
    return (this.config.visibility ?? 'private') === 'public' || app(UrlGenerator).hasValidSignature(request, false)
  }
}

/** The disk's route path: its `url`'s path, else `/storage`. */
function servedPath(config: Record<string, unknown>): string {
  if (typeof config.url !== 'string' || config.url === '') return '/storage'
  return new URL(config.url, 'http://localhost').pathname.replace(/\/+$/, '')
}

/** Laravel's serveFiles(): a `storage.<disk>` route for each local disk with `serve: true`. */
export function serveFiles(application: Application, router: Router): void {
  const disks = application.make(ConfigRepository).get<Record<string, Record<string, unknown>>>('filesystems.disks', {}) ?? {}
  const production = application.isProduction()
  for (const [name, config] of Object.entries(disks)) {
    if (config.driver !== 'local' || config.serve !== true) continue
    const file = new ServeFile(name, config, production)
    router
      .get(`${servedPath(config)}/{path}`, (path: string) => file.handle(app(HttpRequest), path))
      .where('path', '.*')
      .name(`storage.${name}`)
  }
}
