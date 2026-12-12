import { createHash } from 'node:crypto'
import { CACHE_HEADERS, type CacheHeadersRecord, type HttpRequest, type Middleware, type Next } from '@orieljs/contracts'
import { HttpResponse, ResponseHeaders } from '@orieljs/support'

/** The Cache-Control directives `cache.headers` takes, written with `_` as Laravel's are. */
const DIRECTIVES = new Set([
  'public',
  'private',
  'no_cache',
  'no_store',
  'no_transform',
  'must_revalidate',
  'proxy_revalidate',
  'immutable',
  'max_age',
  's_maxage',
  'stale_while_revalidate',
  'stale_if_error',
])

/**
 * Laravel's SetCacheHeaders (`cache.headers:public;max_age=3600;s_maxage=86400;etag`): a GET or HEAD response gets
 * the Cache-Control directives, and with `etag` an ETag from the body's MD5, answering 304 to a matching
 * If-None-Match. A response that sets a cookie, or already says `no-store`, is left alone, so a CDN never stores a
 * page made for one visitor. So is one that gains a cookie on its way out (the `web` group's session cookie): what this
 * middleware wrote is recorded on the request, and the kernel then takes it back.
 */
export class SetCacheHeaders implements Middleware {
  async handle(request: HttpRequest, next: Next, ...parameters: string[]): Promise<HttpResponse> {
    const response = HttpResponse.from(await next(request))
    const method = request.method()
    if (method !== 'GET' && method !== 'HEAD') return response
    if (response.headers.has('set-cookie') || /\bno-store\b/i.test(response.headers.get('cache-control') ?? '')) return response

    const options = parameters
      .join(',')
      .split(';')
      .map((option) => option.trim())
      .filter((option) => option !== '')
    const headers = new ResponseHeaders(response.headers)
    const directives: string[] = []
    let etag = false
    for (const option of options) {
      const [name = '', value] = option.split('=', 2)
      if (name === 'etag') {
        etag = true
        continue
      }
      if (!DIRECTIVES.has(name)) throw new Error(`cache.headers: unknown option "${name}".`)
      const directive = name.replace(/_/g, '-')
      directives.push(value === undefined ? directive : `${directive}=${value}`)
    }
    const holder = request as { [CACHE_HEADERS]?: CacheHeadersRecord }
    const record: CacheHeadersRecord = { ...holder[CACHE_HEADERS] }
    if (directives.length > 0) {
      const written = directives.join(', ')
      // A second cache.headers on the same request keeps the first one's replaced value: that is the page's own.
      const replaced = record.cacheControl !== undefined ? record.cacheControl.replaced : response.headers.get('cache-control')
      headers.set('cache-control', written)
      record.cacheControl = { written, replaced }
      holder[CACHE_HEADERS] = record
    }
    if (!etag) return new HttpResponse(response.content, { status: response.status, statusText: response.statusText, headers })

    const body = new Uint8Array(await response.arrayBuffer())
    const tag = `"${createHash('md5').update(body).digest('hex')}"`
    headers.set('etag', tag)
    record.etag = tag
    holder[CACHE_HEADERS] = record
    if (matches(request.header('if-none-match'), tag)) {
      record.full = { status: response.status, statusText: response.statusText, headers: new ResponseHeaders(response.headers), body }
      const notModified = new ResponseHeaders({ etag: tag })
      const cacheControl = headers.get('cache-control')
      if (cacheControl !== null) notModified.set('cache-control', cacheControl)
      return new HttpResponse(null, { status: 304, headers: notModified })
    }
    return new HttpResponse(body, { status: response.status, statusText: response.statusText, headers })
  }
}

/** If-None-Match holds the tag, weak (`W/"…"`) or not, or `*`. */
function matches(header: string | undefined, tag: string): boolean {
  if (header === undefined) return false
  return header.split(',').some((candidate) => {
    const value = candidate.trim()
    return value === '*' || value === tag || value === `W/${tag}`
  })
}
