import {
  CACHE_HEADERS,
  ClassNames,
  Container,
  type CacheHeadersRecord,
  type HttpRequest,
  type HttpResponse,
  type Middleware,
  type Next,
  type ResponseHeadersLike,
} from '@orieljs/contracts'
import { inject } from '@orieljs/container'

/** Elements whose content isn't markup: a chunk is never cut inside one, so its text is never read as tags. */
const RAW_TEXT = /<(script|style|textarea|title|xmp|noembed|noframes)\b[^>]*>(?![\s\S]*<\/\1)/i

const isHtml = (headers: ResponseHeadersLike) => /^text\/html\b/i.test(headers.get('content-type') ?? '') && !headers.has('content-encoding')

/**
 * Renames the classes in the HTML pages the app sends, as a scrambled production build renamed them in its CSS
 * (`ClassNames`). JSON, files and every other response are left alone, and so is every page when there's no
 * scrambled build. A page held as text is renamed at once; a streamed one (or a file) chunk by chunk, each chunk cut
 * after its last whole tag. A 304 from
 * `cache.headers` holds its page back, and the kernel sends that page instead if a cookie was added on the way out:
 * the held page is renamed here too.
 */
export class RenameClasses implements Middleware {
  readonly #container = inject(Container)

  async handle(request: HttpRequest, next: Next): Promise<HttpResponse> {
    const response = await next(request)
    if (response.status === 304) {
      this.#renameHeldPage(request)
      return response
    }
    // `content`, not `body`: reading `body` would turn a page held as text into a stream.
    const content = response.content
    if (content === null || !isHtml(response.headers)) return response
    const classNames = this.#classNames()
    if (classNames === undefined) return response
    if (typeof content === 'string') response.content = classNames.html(content)
    else if (content instanceof Uint8Array) response.content = classNames.html(new TextDecoder().decode(content))
    else response.content = response.body!.pipeThrough(renamer((html) => classNames.html(html)))
    response.headers.delete('content-length')
    return response
  }

  /** The scrambled build's names, when there is one. */
  #classNames(): ClassNames | undefined {
    if (!this.#container.bound(ClassNames)) return undefined
    const classNames = this.#container.make(ClassNames)
    return classNames.active ? classNames : undefined
  }

  #renameHeldPage(request: HttpRequest): void {
    const full = (request as { [CACHE_HEADERS]?: CacheHeadersRecord })[CACHE_HEADERS]?.full
    if (full === undefined || !isHtml(full.headers)) return
    const classNames = this.#classNames()
    if (classNames === undefined) return
    full.body = new TextEncoder().encode(classNames.html(new TextDecoder().decode(full.body)))
    full.headers.delete('content-length')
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
