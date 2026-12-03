import { ClassNames, type HttpRequest, type Middleware, type Next } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'

/** Elements whose content isn't markup: a chunk is never cut inside one, so its text is never read as tags. */
const RAW_TEXT = /<(script|style|textarea|title|xmp|noembed|noframes)\b[^>]*>(?![\s\S]*<\/\1)/i

/**
 * Renames the classes in the HTML pages the app sends, as a scrambled production build renamed them in its CSS
 * (`ClassNames`). JSON, files and every other response are left alone, and so is every page when there's no
 * scrambled build. A streamed page is renamed chunk by chunk, each chunk cut after its last whole tag.
 */
export class RenameClasses implements Middleware {
  async handle(request: HttpRequest, next: Next): Promise<Response> {
    const response = await next(request)
    if (response.body === null || !/^text\/html\b/i.test(response.headers.get('content-type') ?? '') || response.headers.has('content-encoding')) return response
    // The request's container, read as it runs: one instance serves every request.
    const container = currentContainer()
    if (container === undefined || !container.bound(ClassNames)) return response
    const classNames = container.make(ClassNames)
    if (!classNames.active) return response
    const headers = new Headers(response.headers)
    headers.delete('content-length')
    return new Response(response.body.pipeThrough(renamer((html) => classNames.html(html))), { status: response.status, statusText: response.statusText, headers })
  }
}

/** Decodes the page, renames each whole run of tags, and keeps the rest for the next chunk. */
function renamer(rename: (html: string) => string): TransformStream<Uint8Array, Uint8Array> {
  const decoder = new TextDecoder()
  const encoder = new TextEncoder()
  let carry = ''
  return new TransformStream({
    transform(chunk, controller) {
      const text = carry + decoder.decode(chunk, { stream: true })
      const cut = safeCut(text)
      carry = text.slice(cut)
      if (cut > 0) controller.enqueue(encoder.encode(rename(text.slice(0, cut))))
    },
    flush(controller) {
      const text = carry + decoder.decode()
      if (text !== '') controller.enqueue(encoder.encode(rename(text)))
    },
  })
}

/** Where a chunk of HTML can be cut: after its last `>`, but before a comment or a raw-text element still open there. */
function safeCut(text: string): number {
  let cut = text.lastIndexOf('>') + 1
  if (cut === 0) return 0
  const head = text.slice(0, cut)
  const comment = head.lastIndexOf('<!--')
  if (comment !== -1 && head.indexOf('-->', comment + 4) === -1) cut = comment
  const raw = RAW_TEXT.exec(text.slice(0, cut))
  if (raw !== null) cut = raw.index
  return cut
}
