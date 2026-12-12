import { createReadStream } from 'node:fs'
import { Readable } from 'node:stream'
import type { FileContent, HttpResponse as HttpResponseContract, ResponseContent, ResponseHeadersLike } from '@orieljs/contracts'
import { ResponseHeaders, type HeadersSource } from './ResponseHeaders'

export type { FileContent, ResponseContent }

export interface HttpResponseInit {
  status?: number
  statusText?: string
  headers?: HeadersSource
}

/** What a web Response's body may be (derived, so no DOM lib is needed). */
type WebBody = ConstructorParameters<typeof Response>[0]

/** Statuses a web Response may not give a body to. */
const NULL_BODY = new Set([101, 103, 204, 205, 304])

const isFile = (content: ResponseContent): content is FileContent =>
  content !== null && typeof content === 'object' && (content as FileContent).kind === 'file'

/** A file's bytes as a web stream, opened only when read. */
function fileStream(file: FileContent): ReadableStream<Uint8Array> {
  const range = file.start === undefined ? {} : { start: file.start, ...(file.end === undefined ? {} : { end: file.end }) }
  return Readable.toWeb(createReadStream(file.path, range)) as unknown as ReadableStream<Uint8Array>
}

/** Any content as a web stream (null for none). */
function toStream(content: ResponseContent): ReadableStream<Uint8Array> | null {
  if (content === null) return null
  if (content instanceof ReadableStream) return content
  if (isFile(content)) return fileStream(content)
  const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes)
      controller.close()
    },
  })
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) {
    chunks.push(chunk)
    size += chunk.byteLength
  }
  if (chunks.length === 1) return chunks[0]!
  const all = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    all.set(chunk, offset)
    offset += chunk.byteLength
  }
  return all
}

/**
 * Oriel's response: a status, headers with web `Headers`' methods, and the body as Oriel holds it (`content`), so a
 * server can write text or bytes in one call and a file through a file stream without making a web stream. It reads
 * like a web `Response` too: `body` (a web stream, made the first time it's asked for, and from then on the content),
 * `bodyUsed`, `text()`, `json()`, `arrayBuffer()`, `clone()`. `toWeb()` makes a web `Response`; `from()` takes one.
 */
class OrielHttpResponse implements HttpResponseContract {
  status: number
  statusText: string
  content: ResponseContent
  readonly headers: ResponseHeadersLike
  #used = false
  /** The stream `body` handed out, which marks the body used when it's first read. */
  #observed: ReadableStream<Uint8Array> | undefined

  constructor(content: ResponseContent = null, init: HttpResponseInit = {}) {
    const status = init.status ?? 200
    if (!Number.isInteger(status) || status < 200 || status > 599) {
      throw new RangeError(`A response's status must be from 200 to 599, not ${String(status)}.`)
    }
    this.status = status
    const statusText = init.statusText ?? ''
    // A reason phrase is what a header value may be, as a web Response requires.
    if (/[^\t\x20-\x7e\x80-\xff]/.test(statusText)) throw new TypeError(`Invalid statusText: ${JSON.stringify(statusText)}`)
    this.statusText = statusText
    this.content = content
    this.headers = new ResponseHeaders(init.headers)
  }

  get ok(): boolean {
    return this.status >= 200 && this.status <= 299
  }

  /** What a web Response made by the app says, so this reads as one where one is expected. */
  readonly type = 'default' as const
  readonly url = ''
  readonly redirected = false

  /** The body as a web stream; made once, and from then on it is the content. */
  get body(): ReadableStream<Uint8Array> | null {
    const content = this.content
    if (content === null || content === this.#observed) return content
    this.#observed = this.#observe(toStream(content)!)
    this.content = this.#observed
    return this.#observed
  }

  /** True once the body was read, through `body` or text(), json(), arrayBuffer() or toWeb(). */
  get bodyUsed(): boolean {
    return this.#used
  }

  async arrayBuffer(): Promise<ArrayBuffer> {
    const bytes = await this.#bytes()
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
  }

  async bytes(): Promise<Uint8Array<ArrayBuffer>> {
    return new Uint8Array(await this.arrayBuffer())
  }

  async blob(): Promise<Blob> {
    return new Blob([await this.arrayBuffer()], { type: this.headers.get('content-type') ?? '' })
  }

  /** The body read as a form (urlencoded or multipart, by its Content-Type), as a web Response reads it. */
  async formData(): Promise<FormData> {
    return new Response(await this.arrayBuffer(), { headers: { 'content-type': this.headers.get('content-type') ?? '' } }).formData()
  }

  async text(): Promise<string> {
    const content = this.#take()
    if (typeof content === 'string') return content
    return new TextDecoder().decode(await this.#read(content))
  }

  async json<T = unknown>(): Promise<T> {
    return JSON.parse(await this.text()) as T
  }

  /** A copy that reads on its own: a stream body is split in two (this one keeps one half). */
  clone(): HttpResponseContract {
    if (this.bodyUsed) throw new TypeError('A response whose body was read cannot be cloned.')
    let content = this.content
    if (content instanceof ReadableStream) {
      const [mine, theirs] = content.tee()
      this.content = mine
      content = theirs
    }
    return new OrielHttpResponse(content, { status: this.status, statusText: this.statusText, headers: this.headers })
  }

  /** A web Response with this status, these headers (each Set-Cookie apart) and this body. */
  toWeb(): Response {
    const headers = new Headers()
    for (const [name, values] of this.headers.byName()) for (const value of values) headers.append(name, value)
    let body: WebBody = null
    if (!NULL_BODY.has(this.status)) {
      const content = this.content
      if (typeof content === 'string' || content instanceof Uint8Array) body = content as WebBody
      else body = toStream(content)
      if (content instanceof ReadableStream) this.#used = true
    }
    return new Response(body, { status: this.status, statusText: this.statusText, headers })
  }

  /**
   * An HttpResponse for a web Response (its body streamed as it comes) or another implementation of the contract; an
   * HttpResponse as it is.
   */
  static from(value: Response | HttpResponseContract): HttpResponseContract {
    if (value instanceof OrielHttpResponse) return value
    if (typeof Response !== 'undefined' && value instanceof Response) {
      return new OrielHttpResponse(value.body, { status: value.status, statusText: value.statusText, headers: value.headers })
    }
    const other = value as HttpResponseContract
    return new OrielHttpResponse(other.content, { status: other.status, statusText: other.statusText, headers: other.headers })
  }

  static isResponse(value: unknown): value is HttpResponseContract | Response {
    return value instanceof OrielHttpResponse || (typeof Response !== 'undefined' && value instanceof Response)
  }

  /** `stream` behind a stream that marks this body used on its first read (a lock alone isn't a read). */
  #observe(stream: ReadableStream<Uint8Array>): ReadableStream<Uint8Array> {
    const reader = stream.getReader()
    return new ReadableStream<Uint8Array>(
      {
        pull: async (controller) => {
          this.#used = true
          const { done, value } = await reader.read()
          if (done) controller.close()
          else controller.enqueue(value)
        },
        cancel: (reason) => reader.cancel(reason),
      },
      { highWaterMark: 0 },
    )
  }

  #take(): ResponseContent {
    if (this.bodyUsed) throw new TypeError('This response\'s body was already read.')
    this.#used = true
    return this.content
  }

  async #bytes(): Promise<Uint8Array> {
    const content = this.#take()
    if (typeof content === 'string') return new TextEncoder().encode(content)
    return this.#read(content)
  }

  async #read(content: Exclude<ResponseContent, string>): Promise<Uint8Array> {
    if (content === null) return new Uint8Array(0)
    if (content instanceof Uint8Array) return content
    return readAll(isFile(content) ? fileStream(content) : content)
  }
}

/**
 * Oriel's response: the contract's type (so any implementation fits where one is named), made with `new HttpResponse()`,
 * `HttpResponse.from()` a web Response, and recognised with `instanceof HttpResponse` or `HttpResponse.isResponse()`.
 */
export type HttpResponse = HttpResponseContract
export interface HttpResponseConstructor {
  new (content?: ResponseContent, init?: HttpResponseInit): HttpResponse
  readonly prototype: HttpResponse
  /** An HttpResponse for a web Response (its body streamed as it comes); an HttpResponse as it is. */
  from(value: Response | HttpResponse): HttpResponse
  isResponse(value: unknown): value is HttpResponse | Response
}
export const HttpResponse: HttpResponseConstructor = OrielHttpResponse
