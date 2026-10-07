import type { ModelNotFoundError, OrielError } from '@orieljs/contracts'

/** No route matches the path (Symfony's NotFoundHttpException). */
export class NotFoundHttpError extends Error implements OrielError {
  readonly kind = 'Http' as const
  readonly status = 404
  override readonly name = 'NotFoundHttpError'
  constructor(path: string) {
    super(`The route ${path} could not be found.`)
  }
}

/** The path exists, but not for this method. */
export class MethodNotAllowedHttpError extends Error implements OrielError {
  readonly kind = 'Http' as const
  readonly status = 405
  readonly headers: Record<string, string>
  override readonly name = 'MethodNotAllowedHttpError'
  constructor(method: string, path: string, allowed: string[]) {
    super(`The ${method} method is not supported for route ${path}. Supported methods: ${allowed.join(', ')}.`)
    this.headers = { Allow: allowed.join(', ') }
  }
}

/** route('x') for a name no route has (Symfony's RouteNotFoundException). */
export class RouteNotDefinedError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'RouteNotDefinedError'
  constructor(readonly routeName: string) {
    super(`Route [${routeName}] not defined.`)
  }
}

/** route('posts.show') without a required parameter. */
export class UrlGenerationError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'UrlGenerationError'
  constructor(routeName: string, uri: string, missing: string[]) {
    super(`Missing required parameter for [Route: ${routeName}] [URI: ${uri}] [Missing parameter: ${missing.join(', ')}].`)
  }
}

/** Thrown by the router when a binding finds no row, so a missing model is always a 404. */
export class RouteModelNotFoundError extends Error implements ModelNotFoundError {
  readonly kind = 'ModelNotFound' as const
  readonly status = 404
  readonly ids: unknown[]
  override readonly name = 'RouteModelNotFoundError'
  constructor(readonly model: string, value: unknown) {
    super(`No query results for model [${model}] ${String(value)}`)
    this.ids = [value]
  }
}

/** Internal routing failures (a string action with no controller, a view route with no container, etc). */
export class RoutingError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'RoutingError'
}

/** A signed URL whose signature is missing, wrong or expired (Laravel's InvalidSignatureException). */
export class InvalidUrlSignatureError extends Error implements OrielError {
  readonly kind = 'Http' as const
  readonly status = 403
  override readonly name = 'InvalidUrlSignatureError'
  constructor() {
    super('Invalid signature.')
  }
}

/** Too many requests in the window (Laravel's ThrottleRequestsException): 429 with Retry-After and X-RateLimit-*. */
export class ThrottleRequestsError extends Error implements OrielError {
  readonly kind = 'Http' as const
  readonly status = 429
  override readonly name = 'ThrottleRequestsError'
  constructor(readonly headers: Record<string, string> = {}) {
    super('Too Many Attempts.')
  }
}
