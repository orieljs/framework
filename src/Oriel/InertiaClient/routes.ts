import { browserLocation, currentPath } from './browser'

/** Route name → its parameters. Augmented by the generated routes module (oriel route:types). */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface RouteList {}

/** A route name: the generated ones, or any string before types are generated. */
export type RouteName = [keyof RouteList] extends [never] ? string : Extract<keyof RouteList, string>

/** A parameter value: a scalar, or a model-like object (its `id`, or the {post:slug} field, is used). */
export type RouteParameter = string | number | boolean | { readonly [key: string]: unknown }

type ParametersOf<N> = N extends keyof RouteList ? RouteList[N] : Record<string, RouteParameter>
type RequiredKeys<T> = { [K in keyof T]-?: Record<never, never> extends Pick<T, K> ? never : K }[keyof T]

/** Named parameters (extras become the query string), one value, or values in URI order. */
export type RouteParameters<N> = (ParametersOf<N> & Record<string, unknown>) | RouteParameter | RouteParameter[]

/** route(name) is allowed only when the route has no required parameters. */
export type RouteArguments<N> = [RequiredKeys<ParametersOf<N>>] extends [never]
  ? [parameters?: RouteParameters<N>, absolute?: boolean]
  : [parameters: RouteParameters<N>, absolute?: boolean]

/** One named route: its URI (Laravel syntax) and methods. */
export interface RouteDefinition {
  readonly uri: string
  readonly methods: readonly string[]
}
export type RouteTable = Readonly<Record<string, RouteDefinition>>

const PARAMETER = /\{(\w+)(?::(\w+))?(\?)?\}/g
const WHOLE_OPTIONAL = /^\{(\w+)(?::\w+)?\?\}$/
const TABLE = Symbol.for('oriel:inertia.routes')

const registry = (): { table: RouteTable } => {
  const globals = globalThis as unknown as Record<symbol, { table: RouteTable } | undefined>
  return (globals[TABLE] ??= { table: {} })
}

/** Registers the route table (the generated routes module calls this) and returns it. */
export function defineRoutes<const T extends RouteTable>(table: T): T {
  registry().table = table
  return table
}

export class RouteError extends Error {
  override readonly name = 'RouteError'
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value) as unknown
  return prototype === Object.prototype || prototype === null
}

/** PHP's http_build_query, like the server's UrlGenerator: a[b]=1&a[0]=2, booleans as 1/0. */
function buildQuery(values: Record<string, unknown>): string {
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

/** A model-like object's URL value: the {post:slug} field, else `id`; scalars as they are. */
function routeKey(value: unknown, field: string | undefined): unknown {
  if (typeof value !== 'object' || value === null) return value
  const object = value as Record<string, unknown>
  return field !== undefined ? object[field] : object.id
}

function parametersOf(uri: string): Array<{ name: string; field: string | undefined; optional: boolean }> {
  return [...uri.matchAll(PARAMETER)].map((match) => ({ name: match[1]!, field: match[2], optional: match[3] === '?' }))
}

/**
 * The URL of a named route, like the server's route(): route('posts.show', post), route('posts.show', { post: 1,
 * page: 2 }), route('posts.show', [post, comment]). Relative ('/posts/1') unless `absolute` is true.
 */
export function route<N extends RouteName>(name: N, ...[parameters, absolute = false]: RouteArguments<N>): string {
  const definition = registry().table[name]
  if (definition === undefined) throw new RouteError(`Route [${name}] not defined.`)
  const declared = parametersOf(definition.uri)
  // A lone model-like object (route('posts.show', post)) is the value of the route's only parameter, when that
  // parameter is required. For an optional one the server reads the object's keys as the query, and so does this.
  const only = declared.length === 1 && !declared[0]!.optional ? declared[0]! : undefined
  const isModel = only !== undefined && isPlainObject(parameters) && !Object.hasOwn(parameters, only.name) && Object.hasOwn(parameters, only.field ?? 'id')
  const named: Record<string, unknown> = isModel ? { [only.name]: parameters } : isPlainObject(parameters) ? { ...parameters } : {}
  const positional: unknown[] = Array.isArray(parameters) ? [...parameters] : parameters === undefined || parameters === null || isPlainObject(parameters) ? [] : [parameters]

  const values = new Map<string, string | undefined>()
  const missing: string[] = []
  for (const parameter of declared) {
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
  if (missing.length > 0) {
    throw new RouteError(`Missing required parameter for [Route: ${name}] [URI: ${definition.uri}] [Missing parameter: ${missing.join(', ')}].`)
  }

  const path =
    definition.uri === '/'
      ? ''
      : definition.uri
          .split('/')
          .filter((segment) => {
            const whole = WHOLE_OPTIONAL.exec(segment)
            return whole === null || values.get(whole[1]!) !== undefined
          })
          .map((segment) => segment.replace(PARAMETER, (_match, parameter: string) => encodeURIComponent(values.get(parameter) ?? '')))
          .join('/')
  const query = buildQuery(named)
  const relative = `/${path.replace(/^\/+|\/+$/g, '')}${query === '' ? '' : `?${query}`}`
  if (!absolute) return relative
  return `${browserLocation()?.origin ?? ''}${relative}`
}

/** Is `name` a registered route? */
export function hasRoute(name: string): boolean {
  return Object.hasOwn(registry().table, name)
}

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A regex for the paths a URI matches: parameters match one segment, whole optional segments may be absent. */
function uriPattern(uri: string): RegExp {
  const segments = uri.replace(/^\/+|\/+$/g, '').split('/').filter((segment) => segment !== '')
  const body = segments
    .map((segment) => {
      if (WHOLE_OPTIONAL.test(segment)) return '(?:/[^/]+)?'
      return `/${segment
        .split(PARAMETER)
        .map((part, index) => (index % 4 === 0 ? escape(part) : index % 4 === 1 ? '[^/]+' : ''))
        .join('')}`
    })
    .join('')
  return new RegExp(`^${body === '' ? '/' : body}/?$`)
}

/**
 * The name of the GET route matching the current path (the browser's, or during SSR the page being rendered), or
 * undefined. The server and the browser agree on it, so markup that uses it hydrates unchanged.
 */
export function currentRoute(): string | undefined {
  const path = currentPath()
  if (path === undefined) return undefined
  for (const [name, definition] of Object.entries(registry().table)) {
    if (definition.methods.includes('GET') && uriPattern(definition.uri).test(path)) return name
  }
  return undefined
}

/** 'posts.*' style wildcard match. */
function matches(pattern: string, name: string): boolean {
  return new RegExp(`^${pattern.split('*').map(escape).join('.*')}$`).test(name)
}

/** Does the current route match one of the names or wildcard patterns ('posts.*')? */
export function isCurrentRoute(...patterns: string[]): boolean {
  const current = currentRoute()
  return current !== undefined && patterns.some((pattern) => matches(pattern, current))
}
