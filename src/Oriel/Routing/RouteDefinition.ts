import type { Class, MiddlewareReference, Route, RouteAction } from '@orieljs/contracts'

/** A closure, a [Controller, 'method'] tuple, or a method name inside Route.controller(X).group(). */
export type RouteHandler = RouteAction | string

export interface RouteAttributes {
  /** The group's name prefix ('admin.'); name() appends to it. */
  namePrefix?: string
  /** Group middleware; the route's own middleware() is appended after it. */
  middleware?: MiddlewareReference[]
  /** The group controller that string actions call. */
  controller?: Class<unknown>
  fallback?: boolean
}

export interface UriParameter {
  readonly name: string
  readonly optional: boolean
  /** The binding column from '{post:slug}'. */
  readonly field: string | undefined
}

/** Exported for the URL generator, which reuses these instead of redeclaring them. */
export const PARAMETER = /\{(\w+)(?::(\w+))?(\?)?\}/g
export const WHOLE_OPTIONAL = /^\{(\w+)(?::\w+)?\?\}$/
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function parseParameters(uri: string): UriParameter[] {
  return [...uri.matchAll(PARAMETER)].map((match) => ({ name: match[1]!, optional: match[3] === '?', field: match[2] }))
}

/** Laravel stores URIs without surrounding slashes, and '/' for the root. */
export function normalizeUri(uri: string): string {
  const trimmed = uri.replace(/^\/+|\/+$/g, '')
  return trimmed === '' ? '/' : trimmed
}

/** The form compiled patterns match against: '/posts/1/' → '/posts/1', '/' → ''. */
export function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/^\/+|\/+$/g, '').replace(/\/{2,}/g, '/')
  return trimmed === '' ? '' : `/${trimmed}`
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** The pattern body (no anchors) for a normalised uri; '' for the root. */
function compileBody(uri: string, wheres: Readonly<Record<string, string>>): string {
  if (uri === '/') return ''
  const group = (name: string) => `(?<p_${name}>${wheres[name] ?? '[^/]+'})`
  let body = ''
  for (const segment of uri.split('/')) {
    const whole = WHOLE_OPTIONAL.exec(segment)
    if (whole) {
      body += `(?:/${group(whole[1]!)})?`
      continue
    }
    let piece = ''
    let last = 0
    for (const match of segment.matchAll(PARAMETER)) {
      piece += escapeRegex(segment.slice(last, match.index)) + group(match[1]!) + (match[3] === '?' ? '?' : '')
      last = match.index + match[0].length
    }
    body += `/${piece}${escapeRegex(segment.slice(last))}`
  }
  return body
}

const FALLBACK_SEGMENT = '{fallbackPlaceholder}'

/**
 * Laravel's fallback is '{fallbackPlaceholder}' with where('.*') under the group prefix, so it stays scoped to it:
 * 'api/{fallbackPlaceholder}' matches /api and /api/any/depth but not /about; at the root it matches every path.
 */
function compileFallback(uri: string, wheres: Readonly<Record<string, string>>): RegExp {
  const tail = '(?:/(?<p_fallbackPlaceholder>.*))?'
  if (uri === FALLBACK_SEGMENT) return new RegExp(`^${tail}$`, 's')
  if (!uri.endsWith(`/${FALLBACK_SEGMENT}`)) return new RegExp(`^${compileBody(uri, { ...wheres, fallbackPlaceholder: '.*' })}$`, 's')
  return new RegExp(`^${compileBody(uri.slice(0, -FALLBACK_SEGMENT.length - 1), wheres)}${tail}$`, 's')
}

/** Sort order for matching: fallbacks last, then per-segment specificity; ties keep registration order. */
export function compareRoutes(a: RouteDefinition, b: RouteDefinition): number {
  if (a.isFallback !== b.isFallback) return a.isFallback ? 1 : -1
  const left = a.rank()
  const right = b.rank()
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const x = left[i] ?? -1
    const y = right[i] ?? -1
    if (x !== y) return x - y
  }
  return 0
}

export class RouteDefinition implements Route {
  readonly methods: readonly string[]
  readonly uri: string
  readonly action: RouteHandler
  readonly controller: Class<unknown> | undefined
  readonly isFallback: boolean
  readonly parameters: readonly UriParameter[]
  #name: string | undefined
  readonly #middleware: MiddlewareReference[]
  readonly #excluded: MiddlewareReference[] = []
  #middlewareRevision = 0
  readonly #wheres: Record<string, string> = {}
  #compiled: { regex: RegExp; version: number } | undefined

  constructor(methods: readonly string[], uri: string, action: RouteHandler, attributes: RouteAttributes = {}) {
    this.methods = [...new Set(methods.map((method) => method.toUpperCase()))]
    this.uri = normalizeUri(uri)
    this.action = action
    this.controller = attributes.controller
    this.isFallback = attributes.fallback ?? false
    this.parameters = parseParameters(this.uri)
    this.#name = attributes.namePrefix === undefined || attributes.namePrefix === '' ? undefined : attributes.namePrefix
    this.#middleware = [...(attributes.middleware ?? [])]
  }

  getName(): string | undefined {
    return this.#name
  }

  /** Appends, like Laravel's $action['as'] .= $name. */
  name(name: string): this {
    this.#name = (this.#name ?? '') + name
    return this
  }

  /** middleware('auth', 'verified') or middleware(['auth', 'verified']). */
  middleware(...middleware: Array<MiddlewareReference | readonly MiddlewareReference[]>): this {
    this.#middleware.push(...middleware.flat())
    this.#middlewareRevision++
    return this
  }

  withoutMiddleware(...middleware: MiddlewareReference[]): this {
    this.#excluded.push(...middleware.flat())
    this.#middlewareRevision++
    return this
  }

  where(parameter: string | Record<string, string>, pattern?: string): this {
    if (typeof parameter === 'string') this.#wheres[parameter] = pattern ?? '[^/]+'
    else Object.assign(this.#wheres, parameter)
    this.#compiled = undefined
    return this
  }

  /** Laravel's whereAlpha(): ASCII letters only. One parameter name or several. */
  whereAlpha(parameters: string | readonly string[]): this {
    return this.#assign(parameters, '[a-zA-Z]+')
  }

  /** Laravel's whereAlphaNumeric(): ASCII letters and digits. */
  whereAlphaNumeric(parameters: string | readonly string[]): this {
    return this.#assign(parameters, '[a-zA-Z0-9]+')
  }

  /** Laravel's whereNumber(): digits only. */
  whereNumber(parameters: string | readonly string[]): this {
    return this.#assign(parameters, '[0-9]+')
  }

  /** Laravel's whereUlid(): 26 Crockford base-32 characters, the first at most 7. */
  whereUlid(parameters: string | readonly string[]): this {
    return this.#assign(parameters, '[0-7][0-9a-hjkmnp-tv-zA-HJKMNP-TV-Z]{25}')
  }

  /** Laravel's whereUuid(): five groups of hex digits (8-4-4-4-12), any version. */
  whereUuid(parameters: string | readonly string[]): this {
    return this.#assign(parameters, '[\\da-fA-F]{8}-[\\da-fA-F]{4}-[\\da-fA-F]{4}-[\\da-fA-F]{4}-[\\da-fA-F]{12}')
  }

  /** Laravel's whereIn(): one of the values. Unlike Laravel, each value is matched literally (`c++` is not a pattern). */
  whereIn(parameters: string | readonly string[], values: ReadonlyArray<string | number>): this {
    const first = typeof parameters === 'string' ? parameters : parameters[0]
    if (values.length === 0 && first !== undefined) throw new Error(`Routing requirement for "${first}" cannot be empty.`)
    return this.#assign(parameters, values.map((value) => escapeRegex(String(value))).join('|'))
  }

  /** Changes whenever middleware() or withoutMiddleware() does. */
  middlewareRevision(): number {
    return this.#middlewareRevision
  }

  gatherMiddleware(): MiddlewareReference[] {
    return [...this.#middleware]
  }

  excludedMiddleware(): MiddlewareReference[] {
    return [...this.#excluded]
  }

  wheres(): Record<string, string> {
    return { ...this.#wheres }
  }

  getActionName(): string {
    if (typeof this.action === 'string') return `${this.controller?.name ?? 'Controller'}@${this.action}`
    if (Array.isArray(this.action)) return `${(this.action[0] as Class<unknown>).name}@${String(this.action[1])}`
    return 'Closure'
  }

  /** Decoded parameter values when `path` (normalizePath output) matches, else undefined. */
  match(
    path: string,
    patterns: Readonly<Record<string, string>> = {},
    version = 0,
  ): Record<string, string | undefined> | undefined {
    const found = this.#regex(patterns, version).exec(path)
    if (found === null) return undefined
    const values: Record<string, string | undefined> = {}
    for (const { name } of this.parameters) {
      const raw = found.groups?.[`p_${name}`]
      values[name] = raw === undefined ? undefined : decode(raw)
    }
    return values
  }

  /** Per-segment specificity: static 0, parameter 1, optional parameter 2. Lower sorts first. */
  rank(): number[] {
    if (this.uri === '/') return []
    return this.uri.split('/').map((segment) => (WHOLE_OPTIONAL.test(segment) ? 2 : segment.includes('{') ? 1 : 0))
  }

  #assign(parameters: string | readonly string[], pattern: string): this {
    const names: readonly string[] = typeof parameters === 'string' ? [parameters] : parameters
    return this.where(Object.fromEntries(names.map((name) => [name, pattern])))
  }

  #regex(patterns: Readonly<Record<string, string>>, version: number): RegExp {
    if (this.#compiled !== undefined && this.#compiled.version === version) return this.#compiled.regex
    const wheres = { ...patterns, ...this.#wheres }
    const regex = this.isFallback ? compileFallback(this.uri, wheres) : new RegExp(`^${compileBody(this.uri, wheres)}$`)
    this.#compiled = { regex, version }
    return regex
  }
}
