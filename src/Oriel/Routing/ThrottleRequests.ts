import { createHash } from 'node:crypto'
import { RateLimiter, type HttpRequest, type Middleware, type Next } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { RoutingError, ThrottleRequestsError } from './errors'

const sha1 = (value: string): string => createHash('sha1').update(value).digest('hex')

/** Sets headers, copying the response first when its headers are immutable (Response.redirect()). */
function withHeaders(response: Response, headers: Record<string, string>): Response {
  try {
    for (const [name, value] of Object.entries(headers)) response.headers.set(name, value)
    return response
  } catch {
    const copy = new Headers(response.headers)
    for (const [name, value] of Object.entries(headers)) copy.set(name, value)
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers: copy })
  }
}

/**
 * Laravel's ThrottleRequests (`throttle:<maxAttempts>,<decayMinutes>[,<prefix>]`): counts the client's requests
 * (the signed-in user, else the IP) in a window and answers 429 once there are too many. Responses carry
 * X-RateLimit-Limit and X-RateLimit-Remaining; the 429 adds Retry-After and X-RateLimit-Reset.
 */
export class ThrottleRequests implements Middleware {
  async handle(request: HttpRequest, next: Next, maxAttempts = '60', decayMinutes = '1', prefix = ''): Promise<Response> {
    const max = Number(maxAttempts)
    const decay = Number(decayMinutes)
    if (maxAttempts.trim() === '' || !Number.isInteger(max) || max < 0 || decayMinutes.trim() === '' || !Number.isFinite(decay) || decay <= 0) {
      throw new RoutingError(
        `Invalid throttle parameters "${maxAttempts},${decayMinutes}": use throttle:<maxAttempts>,<decayMinutes>[,<prefix>] (named rate limiters are not supported).`,
      )
    }
    const limiter = inject(RateLimiter)
    const key = prefix + (await this.resolveRequestSignature(request))
    if (await limiter.tooManyAttempts(key, max)) {
      const retryAfter = await limiter.availableIn(key)
      throw new ThrottleRequestsError({
        'X-RateLimit-Limit': String(max),
        'X-RateLimit-Remaining': '0',
        'Retry-After': String(retryAfter),
        'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + retryAfter),
      })
    }
    await limiter.hit(key, Math.round(decay * 60))
    const response = await next(request)
    return withHeaders(response, {
      'X-RateLimit-Limit': String(max),
      'X-RateLimit-Remaining': String(await limiter.remaining(key, max)),
    })
  }

  /** The signed-in user's identifier, else the client IP, hashed (Laravel's resolveRequestSignature()). */
  protected async resolveRequestSignature(request: HttpRequest): Promise<string> {
    const user = await request.user<{ getAuthIdentifier?(): unknown }>()
    if (user !== undefined && user !== null && typeof user.getAuthIdentifier === 'function') {
      return sha1(String(user.getAuthIdentifier()))
    }
    return sha1(`|${request.ip() ?? ''}`)
  }
}
