import type { RequestSource } from '@orieljs/contracts'
import { clientAddress } from './clientAddress'

/** The web Request a source stands for, when it is one (IncomingRequest.raw gives it back as it is). */
export const WEB_REQUEST: unique symbol = Symbol.for('oriel:http.web-request')

/**
 * A web Request as a request source (Bun, app.handle(), tests): its own method, URL, headers, body and signal; the
 * client address given, else the one setClientAddress() holds for it when asked. `toWeb()` is the request itself.
 */
export function webSource(request: Request, address?: string): RequestSource & { readonly [WEB_REQUEST]: Request } {
  const url = new URL(request.url)
  return {
    [WEB_REQUEST]: request,
    scheme: url.protocol === 'https:' ? 'https' : 'http',
    method: request.method,
    target: `${url.pathname}${url.search}`,
    host: url.host,
    header: (name) => request.headers.get(name),
    headers: () => request.headers.entries(),
    body: () => request.body,
    signal: () => request.signal,
    clientAddress: () => address ?? clientAddress(request),
    toWeb: () => request,
  }
}
