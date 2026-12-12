import { stat } from 'node:fs/promises'
import { basename } from 'node:path'
import { ViewFactory, type BodyInit, type HeadersInit, type ResponseContent, type ResponseFactory } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { HttpResponse, ResponseHeaders } from '@orieljs/support'
import { HttpException } from './errors'
import { mimeFromExtension } from './mime'

/** 'attachment; filename="report.pdf"' plus filename* for non-ASCII names (RFC 6266). */
export function contentDisposition(type: 'attachment' | 'inline', name: string): string {
  const fallback = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '\\$&')
  const header = `${type}; filename="${fallback}"`
  return /^[\x20-\x7e]*$/.test(name) ? header : `${header}; filename*=UTF-8''${encodeURIComponent(name)}`
}

/**
 * Any body a web Response takes, as Oriel holds it: text, bytes and streams as they are; an ArrayBuffer or a view as
 * bytes; FormData, a Blob or URLSearchParams through a web Response, whose Content-Type (a multipart boundary, a blob's
 * type) is kept unless one was given.
 */
function toContent(content: BodyInit | null, headers: ResponseHeaders): ResponseContent {
  if (content === null || typeof content === 'string' || content instanceof Uint8Array || content instanceof ReadableStream) return content
  if (content instanceof ArrayBuffer) return new Uint8Array(content)
  if (ArrayBuffer.isView(content)) return new Uint8Array(content.buffer, content.byteOffset, content.byteLength)
  const web = new Response(content)
  const type = web.headers.get('content-type')
  if (type !== null && !headers.has('content-type')) headers.set('content-type', type)
  return web.body
}

/** Laravel's ResponseFactory (the response() helper). */
export class HttpResponseFactory implements ResponseFactory {
  /** Strings default to text/html; charset=utf-8, as in Laravel. */
  make(content: BodyInit | null = null, status = 200, headers?: HeadersInit): HttpResponse {
    const merged = new ResponseHeaders(headers)
    if (typeof content === 'string' && !merged.has('content-type')) merged.set('content-type', 'text/html; charset=utf-8')
    return new HttpResponse(toContent(content, merged), { status, headers: merged })
  }

  json(data: unknown, status = 200, headers?: HeadersInit): HttpResponse {
    const merged = new ResponseHeaders(headers)
    if (!merged.has('content-type')) merged.set('content-type', 'application/json')
    return new HttpResponse(JSON.stringify(data === undefined ? null : data), { status, headers: merged })
  }

  noContent(status = 204): HttpResponse {
    return new HttpResponse(null, { status })
  }

  /** Renders a view (through the ViewFactory) into an HTML response. */
  async view(name: string, data: Record<string, unknown> = {}, status = 200, headers?: HeadersInit): Promise<HttpResponse> {
    const html = await inject(ViewFactory).make(name, data).render()
    return this.make(html, status, headers)
  }

  /** Sends a file as an attachment. A missing file is a 404. */
  download(path: string, name = basename(path), headers?: HeadersInit): Promise<HttpResponse> {
    return this.#file(path, 'attachment', name, headers)
  }

  /** Sends a file for the browser to display (Laravel's response()->file()). */
  file(path: string, headers?: HeadersInit): Promise<HttpResponse> {
    return this.#file(path, 'inline', basename(path), headers)
  }

  stream(body: ReadableStream, status = 200, headers?: HeadersInit): HttpResponse {
    return new HttpResponse(body as ReadableStream<Uint8Array>, { status, headers: new ResponseHeaders(headers) })
  }

  /** The file as the body, opened only when it's written (or read). */
  async #file(path: string, disposition: 'attachment' | 'inline', name: string, headers?: HeadersInit): Promise<HttpResponse> {
    const info = await stat(path).catch(() => undefined)
    // No file path in the message: HTTP error messages are shown to clients.
    if (info === undefined || !info.isFile()) throw new HttpException(404)
    const merged = new ResponseHeaders(headers)
    if (!merged.has('content-type')) merged.set('content-type', mimeFromExtension(name))
    merged.set('content-length', String(info.size))
    merged.set('content-disposition', contentDisposition(disposition, name))
    return new HttpResponse({ kind: 'file', path, size: info.size }, { status: 200, headers: merged })
  }
}
