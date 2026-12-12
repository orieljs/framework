import type { IncomingMessage, ServerResponse } from 'node:http'
import type { RequestSource } from '@orieljs/contracts'
import { requestBody, toWebRequest } from './node'

/**
 * Node's request as a request source, read as it's asked for: the headers as sent (Node's `headersDistinct`, each
 * repeated header joined with `, ` as a web Request joins it), the body as one web stream pulled from `req` (the web
 * Request's too), a signal that aborts when the client goes away before the answer is written, and a web Request only when something asks for one.
 * `fallbackHost` is the Host used when a request has none.
 */
export function nodeSource(req: IncomingMessage, res: ServerResponse, fallbackHost: string): RequestSource {
  let controller: AbortController | undefined
  let web: Request | undefined
  // One stream per request: a second one would get every chunk too and hold them all, read or not.
  let stream: ReadableStream<Uint8Array> | null | undefined
  const body = () => {
    if (stream !== undefined) return stream
    const method = (req.method ?? 'GET').toUpperCase()
    return (stream = method === 'GET' || method === 'HEAD' ? null : requestBody(req))
  }
  return {
    scheme: 'http',
    method: (req.method ?? 'GET').toUpperCase(),
    target: req.url ?? '/',
    host: req.headers.host ?? fallbackHost,
    header(name) {
      const values = req.headersDistinct[name.toLowerCase()]
      return values === undefined ? null : values.join(', ')
    },
    *headers() {
      for (const [name, values] of Object.entries(req.headersDistinct)) if (values !== undefined && !name.startsWith(':')) yield [name, values.join(', ')]
    },
    body,
    signal() {
      if (controller === undefined) {
        const made = new AbortController()
        controller = made
        if (res.destroyed && !res.writableFinished) made.abort()
        else res.once('close', () => void (res.writableFinished || made.abort()))
      }
      return controller.signal
    },
    clientAddress: () => req.socket.remoteAddress,
    toWeb: () => (web ??= toWebRequest(req, res, fallbackHost, body())),
  }
}
