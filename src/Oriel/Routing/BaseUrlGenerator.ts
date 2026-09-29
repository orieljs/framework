import { ConfigRepository, HttpRequest, Session, type Container, type UrlGenerator } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import type { BaseRouter } from './BaseRouter'
import { RouteNotDefinedError, UrlGenerationError } from './errors'
import { PARAMETER, WHOLE_OPTIONAL } from './RouteDefinition'

const VALID_URL = /^(#|\/\/|https?:\/\/|(mailto|tel|sms):)/i

// Duplicated in Http's input.ts on purpose: Http, Routing and Pipeline may not import each other.
const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value) as unknown
  return prototype === Object.prototype || prototype === null
}

/** PHP's http_build_query: nested objects and arrays become a[b]=1&a[0]=2; null/undefined are skipped. */
export function buildQuery(values: Record<string, unknown>): string {
  const pairs: string[] = []
  const add = (key: string, value: unknown): void => {
    if (value === null || value === undefined) return
    if (typeof value === 'object' && (Array.isArray(value) || isPlainObject(value))) {
      for (const [child, nested] of Object.entries(value)) add(`${key}[${child}]`, nested)
      return
    }
    const text = value === true ? '1' : value === false ? '0' : String(value)
    pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(text)}`)
  }
  for (const [key, value] of Object.entries(values)) add(key, value)
  return pairs.join('&')
}

/** A model's URL value: the {post:slug} field when given, else getRouteKey(), else the value itself. */
function routeKey(value: unknown, field: string | undefined): unknown {
  if (typeof value !== 'object' || value === null) return value
  const model = value as { getRouteKey?: () => unknown; getAttribute?: (key: string) => unknown } & Record<string, unknown>
  if (field !== undefined) return typeof model.getAttribute === 'function' ? model.getAttribute(field) : model[field]
  return typeof model.getRouteKey === 'function' ? model.getRouteKey() : value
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
                return value === undefined ? '' : encodeURIComponent(value)
              }),
            )
            .join('/')
    const query = Object.fromEntries(Object.entries(named).map(([key, value]) => [key, routeKey(value, undefined)]))
    return this.to(path, query, absolute)
  }

  asset(path: string): string {
    if (VALID_URL.test(path)) return path
    const base = this.#config<string | undefined>('app.asset_url', undefined)?.replace(/\/+$/, '') ?? this.root()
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
