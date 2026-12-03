import { createHmac, timingSafeEqual } from 'node:crypto'
import { ConfigRepository, Encrypter, HttpRequest, Session, type Container, type UrlGenerator } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import type { BaseRouter } from './BaseRouter'
import { RouteNotDefinedError, RoutingError, UrlGenerationError } from './errors'
import { PARAMETER, WHOLE_OPTIONAL } from './RouteDefinition'

const VALID_URL = /^(#|\/\/|https?:\/\/|(mailto|tel|sms):)/i

// Duplicated in Http's input.ts on purpose: Http, Routing and Pipeline may not import each other.
const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value) as unknown
  return prototype === Object.prototype || prototype === null
}

/** encodeURIComponent with `!'()*` encoded too: RFC 3986, as PHP's rawurlencode. */
const rfc3986 = (text: string): string =>
  encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)

/**
 * PHP's `http_build_query()` with RFC 3986 (Laravel's `Arr::query()`): `!'()*` encoded too. Nested objects and arrays
 * become a[b]=1&a[0]=2; null/undefined are skipped.
 */
export function buildQuery(values: Record<string, unknown>): string {
  const pairs: string[] = []
  const add = (key: string, value: unknown): void => {
    if (value === null || value === undefined) return
    if (typeof value === 'object' && (Array.isArray(value) || isPlainObject(value))) {
      for (const [child, nested] of Object.entries(value)) add(`${key}[${child}]`, nested)
      return
    }
    const text = value === true ? '1' : value === false ? '0' : String(value)
    pairs.push(`${rfc3986(key)}=${rfc3986(text)}`)
  }
  for (const [key, value] of Object.entries(values)) add(key, value)
  return pairs.join('&')
}

/** Whether a where() pattern matches a value with a slash in it. */
function acceptsSlash(pattern: string | undefined): boolean {
  if (pattern === undefined) return false
  try {
    return new RegExp(`^(?:${pattern})$`).test('a/b')
  } catch {
    return false
  }
}

/** A model's URL value: the {post:slug} field when given, else getRouteKey(), else the value itself. */
function routeKey(value: unknown, field: string | undefined): unknown {
  if (typeof value !== 'object' || value === null) return value
  const model = value as { getRouteKey?: () => unknown; getAttribute?: (key: string) => unknown } & Record<string, unknown>
  if (field !== undefined) return typeof model.getAttribute === 'function' ? model.getAttribute(field) : model[field]
  return typeof model.getRouteKey === 'function' ? model.getRouteKey() : value
}

/** HMAC-SHA256 of a URL, hex (Laravel's hash_hmac('sha256', $url, $key)). */
function sign(url: string, key: Uint8Array): string {
  return createHmac('sha256', key).update(url).digest('hex')
}

/** Constant-time string comparison. */
function safeEquals(expected: string, given: string): boolean {
  const a = Buffer.from(expected)
  const b = Buffer.from(given)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** Unix seconds: a Date, or a number of seconds from now (Laravel's availableAt()). */
function availableAt(expiration: Date | number): number {
  return expiration instanceof Date ? Math.floor(expiration.getTime() / 1000) : Math.floor(Date.now() / 1000) + expiration
}

/** Laravel's UrlGenerator. The root is the current request's origin, else config('app.url'). */
export class BaseUrlGenerator implements UrlGenerator {
  constructor(
    private readonly router: BaseRouter,
    private readonly container?: Container,
  ) {}

  /** 'http://localhost' (no trailing slash). */
  root(): string {
    const request = this.#request()
    if (request !== undefined) return new URL(request.url()).origin
    const configured = this.#config<string | undefined>('app.url', undefined)
    return (configured ?? 'http://localhost').replace(/\/+$/, '')
  }

  to(path: string, query: Record<string, unknown> = {}, absolute = true): string {
    const queryString = buildQuery(query)
    const base = VALID_URL.test(path) ? path : this.#join(path, absolute)
    if (queryString === '') return base
    return `${base}${base.includes('?') ? '&' : '?'}${queryString}`
  }

  /**
   * route('posts.show', post) / route('posts.show', [post, comment]) / route('posts.show', { post: 1, page: 2 }).
   * Named values fill their parameters, positional values fill the rest in URI order; extra named values become
   * the query string, extra positional ones are dropped.
   */
  route(name: string, parameters?: unknown, absolute = true): string {
    const route = this.router.getByName(name)
    if (route === undefined) throw new RouteNotDefinedError(name)
    const named: Record<string, unknown> = isPlainObject(parameters) ? { ...parameters } : {}
    const positional: unknown[] = Array.isArray(parameters)
      ? [...parameters]
      : parameters === undefined || parameters === null || isPlainObject(parameters)
        ? []
        : [parameters]

    const values = new Map<string, string | undefined>()
    const wheres = route.wheres()
    const missing: string[] = []
    for (const parameter of route.parameters) {
      let value: unknown
      if (Object.hasOwn(named, parameter.name)) {
        value = named[parameter.name]
        delete named[parameter.name]
      } else if (positional.length > 0) {
        value = positional.shift()
      }
      const key = routeKey(value, parameter.field)
      const text = key === undefined || key === null ? undefined : String(key)
      if (text === undefined && !parameter.optional) missing.push(parameter.name)
      values.set(parameter.name, text)
    }
    if (missing.length > 0) throw new UrlGenerationError(name, route.uri, missing)

    const path =
      route.uri === '/'
        ? ''
        : route.uri
            .split('/')
            .filter((segment) => {
              const whole = WHOLE_OPTIONAL.exec(segment)
              return whole === null || values.get(whole[1]!) !== undefined
            })
            .map((segment) =>
              segment.replace(PARAMETER, (_match, parameter: string) => {
                const value = values.get(parameter)
                if (value === undefined) return ''
                // A parameter whose where() pattern takes slashes ({path} with '.*') keeps them, as Laravel's URLs do.
                return acceptsSlash(wheres[parameter]) ? value.split('/').map(encodeURIComponent).join('/') : encodeURIComponent(value)
              }),
            )
            .join('/')
    const query = Object.fromEntries(Object.entries(named).map(([key, value]) => [key, routeKey(value, undefined)]))
    return this.to(path, query, absolute)
  }

  asset(path: string): string {
    if (VALID_URL.test(path)) return path
    // An empty ASSET_URL= in .env is no asset URL, as Laravel's `?:`.
    const assetUrl = this.#config<string | undefined>('app.asset_url', undefined)?.replace(/\/+$/, '')
    const base = assetUrl === undefined || assetUrl === '' ? this.root() : assetUrl
    const trimmed = path.replace(/^\/+/, '')
    return trimmed === '' ? base : `${base}/${trimmed}`
  }

  /** The current URL without the query string. */
  current(): string {
    return this.#request()?.url() ?? this.root()
  }

  /** The current URL with the query string. */
  full(): string {
    return this.#request()?.fullUrl() ?? this.root()
  }

  /** The Referer header, then the session's previous URL, then `fallback`, then the root (Laravel's order). */
  previous(fallback?: string): string {
    const scope = this.#scope()
    const request = this.#request()
    const referer = request?.header('referer')
    if (referer !== undefined && referer !== '') return this.to(referer)
    if (request !== undefined && scope?.bound(Session)) {
      const previous = scope.make(Session).previousUrl()
      if (previous !== undefined && previous !== '') return this.to(previous)
    }
    return this.to(fallback ?? '/')
  }

  hasRoute(name: string): boolean {
    return this.router.getByName(name) !== undefined
  }

  /**
   * Laravel's URL::signedRoute(): the route URL with its parameters sorted by name, then a `signature` query (the
   * HMAC-SHA256 of that URL, keyed by APP_KEY). `expiration` (a Date, or seconds from now) adds `expires`.
   * `absolute: false` signs the path only (checked by `signed:relative`).
   */
  signedRoute(name: string, parameters?: unknown, expiration?: Date | number, absolute = true): string {
    const named = this.#namedParameters(name, parameters)
    for (const reserved of ['signature', 'expires']) {
      if (Object.hasOwn(named, reserved)) {
        throw new RoutingError(`"${reserved}" is a reserved parameter when generating signed routes. Please rename your route parameter.`)
      }
    }
    if (expiration !== undefined) named.expires = availableAt(expiration)
    const sorted = Object.fromEntries(Object.keys(named).sort().map((key) => [key, named[key]]))
    const signature = sign(this.route(name, sorted, absolute), this.#signingKeys()[0]!)
    return this.route(name, { ...sorted, signature }, absolute)
  }

  /** Laravel's URL::temporarySignedRoute(): a signed URL that expires at `expiration` (a Date, or seconds from now). */
  temporarySignedRoute(name: string, expiration: Date | number, parameters?: unknown, absolute = true): string {
    return this.signedRoute(name, parameters, expiration, absolute)
  }

  /** The request URL carries a correct signature (current or previous APP_KEY) that hasn't expired. */
  hasValidSignature(request: HttpRequest, absolute = true): boolean {
    return this.hasCorrectSignature(request, absolute) && this.signatureHasNotExpired(request)
  }

  /** The signature matches the URL without its `signature` query, in a constant-time comparison. */
  hasCorrectSignature(request: HttpRequest, absolute = true): boolean {
    const full = new URL(request.fullUrl())
    const path = request.path()
    const url = absolute ? request.url() : path === '/' ? '/' : `/${path}`
    const query = full.search
      .slice(1)
      .split('&')
      .filter((pair) => pair !== '' && pair.split('=')[0] !== 'signature')
      .join('&')
    const original = query === '' ? url : `${url}?${query}`
    const given = full.searchParams.get('signature') ?? ''
    return this.#signingKeys().some((key) => safeEquals(sign(original, key), given))
  }

  /** No `expires` query, or one that is still in the future. */
  signatureHasNotExpired(request: HttpRequest): boolean {
    const expires = new URL(request.fullUrl()).searchParams.get('expires')
    if (expires === null || expires === '') return true
    const at = Number(expires)
    return Number.isFinite(at) && Math.floor(Date.now() / 1000) <= at
  }

  /** Named parameters: an object as is, positional values (a list or one value) by the route's parameter names. */
  #namedParameters(name: string, parameters: unknown): Record<string, unknown> {
    if (isPlainObject(parameters)) return { ...parameters }
    const route = this.router.getByName(name)
    if (route === undefined) throw new RouteNotDefinedError(name)
    const values = parameters === undefined || parameters === null ? [] : Array.isArray(parameters) ? parameters : [parameters]
    const named: Record<string, unknown> = {}
    route.parameters.forEach((parameter, index) => {
      if (index < values.length) named[parameter.name] = values[index]
    })
    return named
  }

  /** The Encrypter's key, then its previous keys (config app.previous_keys), so rotated keys still verify. */
  #signingKeys(): Uint8Array[] {
    const scope = this.#scope()
    if (scope === undefined || !scope.bound(Encrypter)) {
      throw new RoutingError('Signed URLs need the Encrypter: set APP_KEY (oriel key:generate).')
    }
    const encrypter = scope.make(Encrypter) as Encrypter & { getAllKeys?(): Uint8Array[] }
    return typeof encrypter.getAllKeys === 'function' ? encrypter.getAllKeys() : [encrypter.getKey()]
  }

  #join(path: string, absolute: boolean): string {
    const trimmed = path.replace(/^\/+|\/+$/g, '')
    if (!absolute) return `/${trimmed}`
    return trimmed === '' ? this.root() : `${this.root()}/${trimmed}`
  }

  #scope(): Container | undefined {
    return currentContainer() ?? this.container
  }

  /** The HttpRequest, only when running inside a request scope. */
  #request(): HttpRequest | undefined {
    const scope = this.#scope()
    return scope?.bound(HttpRequest) ? scope.make(HttpRequest) : undefined
  }

  #config<T>(key: string, fallback: T): T {
    const scope = this.#scope()
    return scope?.bound(ConfigRepository) ? scope.make(ConfigRepository).get<T>(key, fallback) : fallback
  }
}
