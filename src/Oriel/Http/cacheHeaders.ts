import type { CacheHeadersRecord } from '@orieljs/contracts'

/**
 * The response without what `cache.headers` wrote, for one that gained a cookie on its way out. A 304 that
 * `cache.headers` answered becomes the full response it held back, with the headers the outer layers added (their
 * cookies included). Otherwise its Cache-Control goes back to the one it replaced, and its ETag goes. A header an outer
 * layer wrote later, which no longer equals what `cache.headers` wrote, stays.
 */
export function withoutCacheHeaders(response: Response, record: CacheHeadersRecord): Response {
  if (response.status === 304 && record.full !== undefined && response.headers.get('etag') === record.etag) {
    const { full } = record
    const headers = new Headers(full.headers)
    response.headers.forEach((value, name) => {
      if (name !== 'etag' && name !== 'cache-control' && name !== 'set-cookie') headers.set(name, value)
    })
    for (const cookie of response.headers.getSetCookie()) headers.append('set-cookie', cookie)
    return new Response(full.body, { status: full.status, statusText: full.statusText, headers })
  }
  const headers = new Headers(response.headers)
  if (record.cacheControl !== undefined && headers.get('cache-control') === record.cacheControl.written) {
    if (record.cacheControl.replaced === null) headers.delete('cache-control')
    else headers.set('cache-control', record.cacheControl.replaced)
  }
  if (record.etag !== undefined && headers.get('etag') === record.etag) headers.delete('etag')
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}
