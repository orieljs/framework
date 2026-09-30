import type { HttpRequest } from '@orieljs/contracts'
import { Str } from '@orieljs/support'

/** Requests the middleware's `withoutSsr` paths matched: rendered in the browser only. */
const excluded = new WeakSet<HttpRequest>()

/** Marks `request` as client-rendered when it matches one of `paths` (wildcards allowed). */
export function withoutSsr(request: HttpRequest, paths: string[]): void {
  const matches = paths.some((pattern) => {
    const trimmed = pattern === '/' ? pattern : pattern.replace(/^\/+|\/+$/g, '')
    return Str.is(trimmed, request.fullUrl()) || request.is(trimmed)
  })
  if (matches) excluded.add(request)
}

export function isExcludedFromSsr(request: HttpRequest): boolean {
  return excluded.has(request)
}
