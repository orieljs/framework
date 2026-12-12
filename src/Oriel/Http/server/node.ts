import type { ReadStream } from 'node:fs'
import { open } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { pipeline } from 'node:stream/promises'
import type { Application } from '@orieljs/contracts'
import { HttpResponse } from '@orieljs/support'
import { plainServerError } from '../Kernel'
import { nodeSource } from './nodeSource'
import { publicFiles } from './static'
import {
  displayHost,
  exitOnSignals,
  handleSourceSafely,
  terminateRequest,
  type ResolvedServeOptions,
  type RunningServer,
} from './types'

/**
 * The request's body as a web stream that pulls from `req`. Readable.toWeb(req) is not used: cancelling it (readBody
 * does that for a declared length over the limit) closes its controller while the socket still emits data, which
 * throws out of the adapter and kills the process. Cancelling this one just stops listening; node drops the unread
 * remainder once the response finishes.
 */
export function requestBody(req: IncomingMessage): ReadableStream<Uint8Array> {
  let finished = false
  const detach = () => {
    finished = true
    req.off('data', onData)
    req.off('end', onEnd)
    req.off('error', onError)
    req.off('close', onClose)
  }
  let controller!: ReadableStreamDefaultController<Uint8Array>
  const onData = (chunk: Buffer) => {
    if (finished) return
    controller.enqueue(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength))
    if ((controller.desiredSize ?? 0) <= 0) req.pause()
  }
  const onEnd = () => {
    if (finished) return
    detach()
    controller.close()
  }
  const onError = (error: Error) => {
    if (finished) return
    detach()
    controller.error(error)
  }
  const onClose = () => {
    if (!finished && !req.complete) onError(new Error('The request was aborted.'))
  }
  return new ReadableStream<Uint8Array>(
    {
      start(c) {
        controller = c
        // Made after the client left: no 'close' will come, so say so now rather than wait forever.
        if (req.destroyed && !req.readableEnded) {
          finished = true
          c.error(new Error('The request was aborted.'))
          return
        }
        req.on('data', onData)
        req.on('end', onEnd)
        req.on('error', onError)
        req.on('close', onClose)
        req.pause()
      },
      pull() {
        req.resume()
      },
      cancel() {
        detach()
      },
    },
    { highWaterMark: 0 },
  )
}

/**
 * node:http IncomingMessage → web Request (the body streams; the signal aborts when the client goes away). `body` is
 * the request's body stream when one was made already (a second would hold every chunk too).
 */
export function toWebRequest(req: IncomingMessage, res: ServerResponse, fallbackHost: string, body?: ReadableStream<Uint8Array> | null): Request {
  // Concatenate rather than resolve: a target such as '//evil.com/x' must stay on this host, not become evil.com.
  const target = req.url ?? '/'
  const url = new URL(`http://${req.headers.host ?? fallbackHost}${target.startsWith('/') ? target : `/${target}`}`)
  const headers = new Headers()
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    const name = req.rawHeaders[i]!
    if (!name.startsWith(':')) headers.append(name, req.rawHeaders[i + 1]!)
  }
  const method = (req.method ?? 'GET').toUpperCase()
  const controller = new AbortController()
  res.once('close', () => {
    if (!res.writableFinished) controller.abort()
  })
  const init: RequestInit & { duplex?: 'half' } = { method, headers, signal: controller.signal }
  if (method !== 'GET' && method !== 'HEAD') {
    init.body = body ?? requestBody(req)
    init.duplex = 'half'
  }
  return new Request(url, init)
}

/** A body read in full before the event loop's next turn, up to this size, goes out in one write. */
const AT_ONCE_LIMIT = 1024 * 1024

const NOT_YET = Symbol('not yet')

/** Resolves once the response is written or its connection closed. */
function settled(res: ServerResponse): Promise<void> {
  if (res.writableFinished || res.destroyed) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      res.off('finish', done)
      res.off('close', done)
      resolve()
    }
    res.on('finish', done)
    res.on('close', done)
  })
}

/** Resolves once the response can take more, or its connection closed (at once if it already has). */
function drained(res: ServerResponse): Promise<void> {
  if (res.destroyed) return Promise.resolve()
  return new Promise((resolve) => {
    const done = () => {
      res.off('drain', done)
      res.off('close', done)
      resolve()
    }
    res.on('drain', done)
    res.on('close', done)
  })
}

/** Web Response → ServerResponse, as writeHttpResponse() writes Oriel's (for hosts that hand Oriel a web Response). */
export function writeResponse(res: ServerResponse, response: Response): Promise<void> {
  return writeHttpResponse(res, HttpResponse.from(response))
}

/**
 * An HttpResponse → ServerResponse. Several Set-Cookie headers stay separate. Text and bytes go out in one write (Node
 * adds the Content-Length); a file through a file read stream (its range when it has one); a stream as it comes (see
 * writeStream()). Resolves once the response is written or the connection closed; a body that fails rejects, so the
 * caller cuts the connection.
 */
export async function writeHttpResponse(res: ServerResponse, response: HttpResponse): Promise<void> {
  res.statusCode = response.status
  if (response.statusText !== '') res.statusMessage = response.statusText
  for (const [name, values] of response.headers.byName()) res.setHeader(name, name === 'set-cookie' ? [...values] : values.join(', '))
  const content = response.content
  if (content === null) {
    res.end()
    return
  }
  if (typeof content === 'string' || content instanceof Uint8Array) {
    res.end(content)
    return settled(res)
  }
  if (content instanceof ReadableStream) return writeStream(res, content)
  const range = content.start === undefined ? {} : { start: content.start, ...(content.end === undefined ? {} : { end: content.end }) }
  // Opened before anything is sent: a file that can't be (gone, or not readable) is the caller's 500, not a cut connection.
  const file = await open(content.path)
  let stream: ReadStream
  try {
    stream = file.createReadStream(range)
  } catch (error) {
    await file.close()
    throw error
  }
  await pipeline(stream, res)
}

/**
 * A web stream → ServerResponse. Reads that all complete before the event loop's next turn (a page whose chunks are
 * ready at once), up to 1 MiB, go out in one write with a Content-Length. Anything else streams as it comes: what was
 * read first, then each chunk, waiting while the client is slow to read; a client that goes away cancels the body.
 */
async function writeStream(res: ServerResponse, body: ReadableStream<Uint8Array>): Promise<void> {
  const reader = body.getReader()
  const ready: Uint8Array[] = []
  let size = 0
  // One turn of the event loop: reads that complete before it are the body at once; a read still waiting isn't.
  const turn = new Promise<typeof NOT_YET>((resolve) => setImmediate(() => resolve(NOT_YET)))
  let waiting: ReturnType<typeof reader.read> | undefined
  while (size <= AT_ONCE_LIMIT) {
    const read = reader.read()
    const result = await Promise.race([read, turn])
    if (result === NOT_YET) {
      waiting = read
      break
    }
    if (result.done) {
      res.end(ready.length === 1 ? ready[0] : Buffer.concat(ready, size))
      return settled(res)
    }
    ready.push(result.value)
    size += result.value.byteLength
  }

  let gone = false
  const onClose = () => {
    if (res.writableFinished) return
    gone = true
    reader.cancel().catch(() => undefined)
  }
  // A connection that closed while the app answered, or during the turn above, has fired 'close' already.
  if (res.destroyed) {
    onClose()
    return
  }
  res.once('close', onClose)
  try {
    for (const chunk of ready) {
      if (!res.write(chunk)) await drained(res)
      if (gone) return
    }
    for (let result = await (waiting ?? reader.read()); !result.done; result = await reader.read()) {
      if (gone) return
      if (!res.write(result.value)) await drained(res)
      if (gone) return
    }
    if (!gone) res.end()
    await settled(res)
  } finally {
    res.off('close', onClose)
  }
}

/**
 * A node:http request listener for the app: a public file when one matches, else the app's answer, then the
 * terminable middleware. `serve` uses it, and so does any host that hands Oriel Node's request and response (Vercel's
 * functions). `fallbackHost` is the Host used when a request has none. `waitUntil` gives, per request, a host's way
 * to keep work alive after the response (Vercel's `waitUntil()`): the terminate work (terminable middleware,
 * `dispatchAfterResponse()` jobs) goes to it, and the handler resolves once the response is written. Without one,
 * the handler waits for that work.
 */
export function nodeRequestHandler(
  app: Application,
  options: { publicPath?: string; fallbackHost: string; waitUntil?: () => ((work: Promise<unknown>) => void) | undefined },
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const files = options.publicPath === undefined ? undefined : publicFiles(options.publicPath, { live: () => !app.isProduction() })
  return async (req, res) => {
    const source = nodeSource(req, res, options.fallbackHost)
    const response = await handleSourceSafely(app, source, files)
    try {
      await writeHttpResponse(res, response)
    } catch (error) {
      if (res.headersSent || res.destroyed) {
        // The client went away mid-response, or the body failed.
        res.destroy()
      } else {
        // Node refused the status line or a header, or a file couldn't be opened: a 500 that says so in the log, not a cut
        // connection.
        console.error(error)
        for (const name of res.getHeaderNames()) res.removeHeader(name)
        res.statusMessage = ''
        await writeHttpResponse(res, plainServerError()).catch(() => void res.destroy())
      }
    }
    const waitUntil = options.waitUntil?.()
    // terminateRequest() logs what fails in it, so the work handed over never rejects.
    if (waitUntil !== undefined) waitUntil(terminateRequest(app, source, response))
    else await terminateRequest(app, source, response)
  }
}

/**
 * node:http's timeouts in ms: keep-alive as given, the headers one second past it (so a reused connection's next
 * request isn't cut while its headers arrive), never past a non-zero request timeout.
 */
export function nodeTimeouts(options: ResolvedServeOptions): { keepAliveTimeout: number; headersTimeout: number; requestTimeout: number } {
  const keepAliveTimeout = options.keepAliveTimeout * 1000
  const requestTimeout = options.requestTimeout * 1000
  const headersTimeout = requestTimeout > 0 ? Math.min(keepAliveTimeout + 1000, requestTimeout) : keepAliveTimeout + 1000
  return { keepAliveTimeout, headersTimeout, requestTimeout }
}

export async function serveNode(app: Application, options: ResolvedServeOptions): Promise<RunningServer> {
  const handle = nodeRequestHandler(app, {
    ...(options.publicPath !== undefined && { publicPath: options.publicPath }),
    fallbackHost: `${displayHost(options.hostname)}:${options.port}`,
  })
  const server = createServer(nodeTimeouts(options), (req, res) => void handle(req, res))

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.port, options.hostname, () => {
      server.off('error', reject)
      resolve()
    })
  })

  const address = server.address() as AddressInfo
  const closed = new Promise<void>((resolve) => server.once('close', () => resolve()))
  let closing: Promise<void> | undefined
  const close = () =>
    (closing ??= (async () => {
      const done = new Promise<void>((resolve) => server.close(() => resolve()))
      // Keep-alive connections become idle once their request finishes; close them as that happens.
      server.closeIdleConnections()
      const idle = setInterval(() => server.closeIdleConnections(), 50)
      const force = setTimeout(() => server.closeAllConnections(), options.shutdownTimeout)
      await done
      clearInterval(idle)
      clearTimeout(force)
    })())
  if (options.signals) exitOnSignals(close, closed, app)

  return {
    runtime: 'node',
    hostname: options.hostname,
    port: address.port,
    url: `http://${displayHost(options.hostname)}:${address.port}`,
    workers: 1,
    close,
    closed,
  }
}
