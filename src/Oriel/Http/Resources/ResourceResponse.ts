import type { HttpRequest, Responsable } from '@orieljs/contracts'
import { HttpResponse, ResponseHeaders } from '@orieljs/support'
import type { JsonResource } from './JsonResource'

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value) as unknown
  return prototype === Object.prototype || prototype === null
}

const isEmpty = (value: Record<string, unknown>): boolean => Object.keys(value).length === 0

/** Laravel's array_merge_recursive() for the response's top-level keys: objects merge, lists join, a later value wins. */
export function mergeJson(target: Record<string, unknown>, ...sources: Record<string, unknown>[]): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...target }
  for (const source of sources) {
    for (const [key, value] of Object.entries(source)) {
      const current = merged[key]
      if (isPlainObject(current) && isPlainObject(value)) merged[key] = mergeJson(current, value)
      else if (Array.isArray(current) && Array.isArray(value)) merged[key] = [...current, ...value]
      else merged[key] = value
    }
  }
  return merged
}

/**
 * Laravel's ResourceResponse: the resource's JSON in its wrapper key (`data`), beside `with()`'s and `additional()`'s
 * keys. Without a wrapper (withoutWrapping()) the JSON is bare, unless there are such keys to put beside it. A model
 * created during the request answers 201, as Laravel's.
 */
export class ResourceResponse implements Responsable {
  protected status: number | undefined
  protected readonly headers: Headers = new Headers()

  constructor(readonly resource: JsonResource) {}

  setStatusCode(status: number): this {
    this.status = status
    return this
  }

  header(name: string, value: string): this {
    this.headers.set(name, value)
    return this
  }

  withHeaders(headers: Record<string, string>): this {
    for (const [name, value] of Object.entries(headers)) this.headers.set(name, value)
    return this
  }

  /** The body's top-level keys beside the data: with()'s and additional()'s (a paginated collection adds links and meta). */
  protected extra(request: HttpRequest): Record<string, unknown>[] {
    return [this.resource.with(request), this.resource.getAdditional()]
  }

  /** The JSON body: the resolved data, wrapped, beside the extra keys. */
  body(request: HttpRequest): unknown {
    return this.wrap(this.resource.resolve(request), this.extra(request))
  }

  protected wrap(data: unknown, extra: Record<string, unknown>[]): unknown {
    const wrapper = this.resource.wrapperKey()
    const unwrapped = (key: string) => !isPlainObject(data) || !Object.hasOwn(data, key)
    const hasExtra = extra.some((keys) => !isEmpty(keys))
    let wrapped: Record<string, unknown> | undefined
    if (wrapper !== null && unwrapped(wrapper)) wrapped = { [wrapper]: data }
    else if (hasExtra && (wrapper === null || unwrapped(wrapper))) wrapped = { [wrapper ?? 'data']: data }
    else if (isPlainObject(data)) wrapped = data
    if (wrapped === undefined) return data
    return mergeJson(wrapped, ...extra)
  }

  protected defaultStatus(): number {
    const model = this.resource.resource as { wasRecentlyCreated?: unknown } | null | undefined
    return typeof model === 'object' && model !== null && model.wasRecentlyCreated === true ? 201 : 200
  }

  async toResponse(request: HttpRequest): Promise<HttpResponse> {
    const headers = new ResponseHeaders(this.headers)
    headers.set('content-type', 'application/json')
    const response = new HttpResponse(JSON.stringify(this.body(request)), { status: this.status ?? this.defaultStatus(), headers })
    this.resource.withResponse(request, response)
    return response
  }
}

/** The keys of a paginator's JSON that Laravel moves to `links` (the rest, but `data`, go in `meta`). */
const LINK_KEYS = { first: 'first_page_url', last: 'last_page_url', prev: 'prev_page_url', next: 'next_page_url' } as const

/**
 * Laravel's PaginatedResourceResponse: a collection over a paginator answers its data with `links` (first, last, prev,
 * next) and `meta` (the paginator's other keys), then with()'s and additional()'s keys.
 */
export class PaginatedResourceResponse extends ResourceResponse {
  protected override extra(request: HttpRequest): Record<string, unknown>[] {
    return [this.paginationInformation(), ...super.extra(request)]
  }

  protected paginationInformation(): Record<string, unknown> {
    const paginated = (this.resource.resource as { toArray(): Record<string, unknown> }).toArray()
    const links: Record<string, unknown> = {}
    for (const [name, key] of Object.entries(LINK_KEYS)) links[name] = paginated[key] ?? null
    const meta: Record<string, unknown> = {}
    const moved = new Set<string>(['data', ...Object.values(LINK_KEYS)])
    for (const [key, value] of Object.entries(paginated)) if (!moved.has(key)) meta[key] = value
    return { links, meta }
  }
}
