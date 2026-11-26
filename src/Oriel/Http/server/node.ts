import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as NodeReadableStream } from 'node:stream/web'
import type { Application } from '@orieljs/contracts'
import { setClientAddress } from '../clientAddress'
import {
  displayHost,
  exitOnSignals,
  handleSafely,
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
function requestBody(req: IncomingMessage): ReadableStream<Uint8Array> {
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

/** node:http IncomingMessage → web Request (the body streams; the signal aborts when the client goes away). */
export function toWebRequest(req: IncomingMessage, res: ServerResponse, fallbackHost: string): Request {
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
    init.body = requestBody(req)
    init.duplex = 'half'
  }
  return new Request(url, init)
}

/** Web Response → ServerResponse, streaming the body with backpressure. Several Set-Cookie headers stay separate. */
export async function writeResponse(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status
  if (response.statusText !== '') res.statusMessage = response.statusText
  response.headers.forEach((value, name) => {
    if (name !== 'set-cookie') res.setHeader(name, value)
  })
  const cookies = response.headers.getSetCookie()
  if (cookies.length > 0) res.setHeader('set-cookie', cookies)
  if (response.body === null) {
    res.end()
    return
  }
  await pipeline(Readable.fromWeb(response.body as unknown as NodeReadableStream<Uint8Array>), res)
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
  return async (req, res) => {
    let request: Request
    try {
      request = toWebRequest(req, res, options.fallbackHost)
    } catch {
      res.statusCode = 400
      res.end('Bad Request')
      return
    }
    setClientAddress(request, req.socket.remoteAddress)
    const response = await handleSafely(app, request, options.publicPath)
    try {
      await writeResponse(res, response)
    } catch {
      // The client went away mid-response.
      res.destroy()
    }
    const waitUntil = options.waitUntil?.()
    // terminateRequest() logs what fails in it, so the work handed over never rejects.
    if (waitUntil !== undefined) waitUntil(terminateRequest(app, request, response))
    else await terminateRequest(app, request, response)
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
    close,
    closed,
  }
}
