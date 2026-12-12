import type { HttpResponse, OrielError } from '@orieljs/contracts'

/** Symfony's HttpException: abort(404), abort(403, 'Nope'). An empty message renders as the status text. */
export class HttpException extends Error implements OrielError {
  readonly kind = 'Http' as const
  override readonly name = 'HttpException'
  constructor(
    readonly status: number,
    message = '',
    readonly headers: Record<string, string> = {},
  ) {
    super(message)
  }
}

/** Carries a ready response (Oriel's or a web one) out of deep code: abort(response). The handler returns it as is. */
export class HttpResponseException extends Error implements OrielError {
  readonly kind = 'Http' as const
  override readonly name = 'HttpResponseException'
  readonly status: number
  constructor(readonly response: Response | HttpResponse) {
    super(`HTTP response exception (${response.status}).`)
    this.status = response.status
  }
}

/** Http's internal failures (not thrown by this package itself; used by the kernel and error rendering). */
export class HttpServerError extends Error implements OrielError {
  readonly kind = 'Server' as const
  readonly status = 500
  override readonly name = 'HttpServerError'
}
