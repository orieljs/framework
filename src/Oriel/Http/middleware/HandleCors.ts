import { ConfigRepository, type HttpRequest, type Middleware, type Next } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'

/** config('cors'), as Laravel's config/cors.php. */
export interface CorsConfig {
  paths: string[]
  allowed_methods: string[]
  allowed_origins: string[]
  allowed_origins_patterns: Array<string | RegExp>
  allowed_headers: string[]
  exposed_headers: string[]
  max_age: number | null
  supports_credentials: boolean
}

/** Laravel's config/cors.php defaults: `api/*` open to every origin, without credentials. */
export const CORS_DEFAULTS: CorsConfig = {
  paths: ['api/*'],
  allowed_methods: ['*'],
  allowed_origins: ['*'],
  allowed_origins_patterns: [],
  allowed_headers: ['*'],
  exposed_headers: [],
  max_age: 0,
  supports_credentials: false,
}

/** The config/cors.ts that `install:api` writes, and the API kit has. */
export const CORS_CONFIG_STUB = `export default {
  paths: ['api/*'],
  allowed_methods: ['*'],
  allowed_origins: ['*'],
  allowed_origins_patterns: [],
  allowed_headers: ['*'],
  exposed_headers: [],
  max_age: 0,
  supports_credentials: false,
}
`

/**
 * Laravel's HandleCors (fruitcake/php-cors): on a path in `cors.paths`, a preflight (`OPTIONS` with
 * `Access-Control-Request-Method`) is answered at once with 204, and every other response gets the CORS headers.
 * Other paths are left alone.
 */
export class HandleCors implements Middleware {
  async handle(request: HttpRequest, next: Next): Promise<Response> {
    const options = corsOptions()
    if (!options.paths.some((path) => matches(request, path))) return next(request)

    if (request.method() === 'OPTIONS' && request.header('access-control-request-method') !== undefined) {
      const headers = new Headers()
      new Cors(options).preflightHeaders(request, headers)
      vary(headers, 'Access-Control-Request-Method')
      return new Response(null, { status: 204, headers })
    }

    return addCorsHeaders(request, await next(request), options)
  }
}

/**
 * HandleCors's header step: on a path in `cors.paths`, the response with the actual-request CORS headers (and `Vary:
 * Access-Control-Request-Method` for an OPTIONS request); on any other path, the response as it is. The kernel also
 * uses it for an error raised while the request is read, before the global middleware run.
 */
export function addCorsHeaders(request: HttpRequest, response: Response, options: CorsConfig = corsOptions()): Response {
  if (!options.paths.some((path) => matches(request, path))) return response
  const headers = new Headers()
  if (request.method() === 'OPTIONS') vary(headers, 'Access-Control-Request-Method')
  new Cors(options).actualHeaders(request, headers)
  return withHeaders(response, headers)
}

function corsOptions(): CorsConfig {
  const container = currentContainer()
  const configured = container?.bound(ConfigRepository) ? container.make(ConfigRepository).get<Partial<CorsConfig>>('cors') : undefined
  return { ...CORS_DEFAULTS, ...configured }
}

/** Laravel's hasMatchingPath(): `request.is()` patterns, or a full URL. */
function matches(request: HttpRequest, path: string): boolean {
  const pattern = path === '/' ? path : path.replace(/^\/+|\/+$/g, '')
  return request.is(pattern) || request.fullUrl() === path
}

const wildcard = (origin: string) => new RegExp(`^${origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\*/g, '.*')}$`, 'u')

class Cors {
  readonly #allowAllOrigins: boolean
  readonly #origins: string[]
  readonly #patterns: RegExp[]

  constructor(private readonly options: CorsConfig) {
    this.#allowAllOrigins = options.allowed_origins.includes('*')
    this.#origins = options.allowed_origins.filter((origin) => !origin.includes('*'))
    this.#patterns = [
      ...options.allowed_origins.filter((origin) => origin !== '*' && origin.includes('*')).map(wildcard),
      ...options.allowed_origins_patterns.map((pattern) => (pattern instanceof RegExp ? pattern : new RegExp(pattern, 'u'))),
    ]
  }

  preflightHeaders(request: HttpRequest, headers: Headers): void {
    this.#origin(request, headers)
    if (!headers.has('access-control-allow-origin')) return
    this.#credentials(headers)
    this.#methods(request, headers)
    this.#allowedHeaders(request, headers)
    if (this.options.max_age !== null && this.options.max_age !== undefined) {
      headers.set('Access-Control-Max-Age', String(this.options.max_age))
    }
  }

  actualHeaders(request: HttpRequest, headers: Headers): void {
    this.#origin(request, headers)
    if (!headers.has('access-control-allow-origin')) return
    this.#credentials(headers)
    if (this.options.exposed_headers.length > 0) headers.set('Access-Control-Expose-Headers', this.options.exposed_headers.join(', '))
  }

  #origin(request: HttpRequest, headers: Headers): void {
    const origin = request.header('origin')
    if (this.#allowAllOrigins && !this.options.supports_credentials) {
      headers.set('Access-Control-Allow-Origin', '*')
    } else if (!this.#allowAllOrigins && this.#patterns.length === 0 && this.#origins.length === 1) {
      headers.set('Access-Control-Allow-Origin', this.#origins[0]!)
    } else {
      if (origin !== undefined && this.#allowed(origin)) headers.set('Access-Control-Allow-Origin', origin)
      vary(headers, 'Origin')
    }
  }

  #allowed(origin: string): boolean {
    return this.#allowAllOrigins || this.#origins.includes(origin) || this.#patterns.some((pattern) => pattern.test(origin))
  }

  #credentials(headers: Headers): void {
    if (this.options.supports_credentials) headers.set('Access-Control-Allow-Credentials', 'true')
  }

  #methods(request: HttpRequest, headers: Headers): void {
    let methods = this.options.allowed_methods.map((method) => method.toUpperCase()).join(', ')
    if (this.options.allowed_methods.includes('*')) {
      methods = (request.header('access-control-request-method') ?? '').toUpperCase()
      vary(headers, 'Access-Control-Request-Method')
    }
    if (methods !== '') headers.set('Access-Control-Allow-Methods', methods)
  }

  #allowedHeaders(request: HttpRequest, headers: Headers): void {
    let allowed = this.options.allowed_headers.join(', ')
    if (this.options.allowed_headers.includes('*')) {
      allowed = request.header('access-control-request-headers') ?? ''
      vary(headers, 'Access-Control-Request-Headers')
    }
    if (allowed !== '') headers.set('Access-Control-Allow-Headers', allowed)
  }
}

/** Adds a name to Vary unless it's there. */
function vary(headers: Headers, name: string): void {
  const current = headers.get('vary')
  if (current === null || current === '') headers.set('Vary', name)
  else if (!current.split(',').some((entry) => entry.trim().toLowerCase() === name.toLowerCase())) headers.set('Vary', `${current}, ${name}`)
}

/** Sets the CORS headers on the response (Vary appended to its own), on a copy when its headers are immutable. */
function withHeaders(response: Response, cors: Headers): Response {
  const apply = (target: Headers) => {
    for (const [name, value] of cors) {
      if (name === 'vary') for (const entry of value.split(',')) vary(target, entry.trim())
      else target.set(name, value)
    }
  }
  try {
    apply(response.headers)
    return response
  } catch {
    const copy = new Headers(response.headers)
    apply(copy)
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers: copy })
  }
}
