import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { Readable } from 'node:stream'
import { ViewFactory, type BodyInit, type HeadersInit, type ResponseFactory } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { HttpException } from './errors'
import { mimeFromExtension } from './mime'

/** 'attachment; filename="report.pdf"' plus filename* for non-ASCII names (RFC 6266). */
export function contentDisposition(type: 'attachment' | 'inline', name: string): string {
  const fallback = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '\\$&')
  const header = `${type}; filename="${fallback}"`
  return /^[\x20-\x7e]*$/.test(name) ? header : `${header}; filename*=UTF-8''${encodeURIComponent(name)}`
}

/** Laravel's ResponseFactory (the response() helper). */
export class HttpResponseFactory implements ResponseFactory {
  /** Strings default to text/html; charset=utf-8, as in Laravel. */
  make(content: BodyInit | null = null, status = 200, headers?: HeadersInit): Response {
    const merged = new Headers(headers)
    if (typeof content === 'string' && !merged.has('content-type')) merged.set('content-type', 'text/html; charset=utf-8')
    return new Response(content, { status, headers: merged })
  }

  json(data: unknown, status = 200, headers?: HeadersInit): Response {
    const merged = new Headers(headers)
    if (!merged.has('content-type')) merged.set('content-type', 'application/json')
    return new Response(JSON.stringify(data === undefined ? null : data), { status, headers: merged })
  }

  noContent(status = 204): Response {
    return new Response(null, { status })
  }

  /** Renders a view (through the ViewFactory) into an HTML response. */
  async view(name: string, data: Record<string, unknown> = {}, status = 200, headers?: HeadersInit): Promise<Response> {
    const html = await inject(ViewFactory).make(name, data).render()
    return this.make(html, status, headers)
  }

  /** Streams a file as an attachment. A missing file is a 404. */
  download(path: string, name = basename(path), headers?: HeadersInit): Promise<Response> {
    return this.#file(path, 'attachment', name, headers)
  }

  /** Streams a file for the browser to display (Laravel's response()->file()). */
  file(path: string, headers?: HeadersInit): Promise<Response> {
    return this.#file(path, 'inline', basename(path), headers)
  }

  stream(body: ReadableStream, status = 200, headers?: HeadersInit): Response {
    return new Response(body, { status, headers })
  }

  async #file(path: string, disposition: 'attachment' | 'inline', name: string, headers?: HeadersInit): Promise<Response> {
    const info = await stat(path).catch(() => undefined)
    // No file path in the message: HTTP error messages are shown to clients.
    if (info === undefined || !info.isFile()) throw new HttpException(404)
    const merged = new Headers(headers)
    if (!merged.has('content-type')) merged.set('content-type', mimeFromExtension(name))
    merged.set('content-length', String(info.size))
    merged.set('content-disposition', contentDisposition(disposition, name))
    const body = Readable.toWeb(createReadStream(path)) as ReadableStream<Uint8Array>
    return new Response(body, { status: 200, headers: merged })
  }
}
