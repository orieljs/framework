import { createHash } from 'node:crypto'
import { RateLimiter, type HttpRequest, type Middleware, type Next, type RateLimit } from '@orieljs/contracts'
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
 * X-RateLimit-Limit and X-RateLimit-Remaining; the 429 adds Retry-After and X-RateLimit-Reset. `throttle:<name>`
 * uses the limits `RateLimiter.for(name, …)` returns for the request instead.
 */
export class ThrottleRequests implements Middleware {
  async handle(request: HttpRequest, next: Next, ...parameters: string[]): Promise<Response> {
    if (parameters.length === 1 && !/^\d+$/.test(parameters[0]!.trim())) return this.#named(request, next, parameters[0]!)
    const [maxAttempts = '60', decayMinutes = '1', prefix = ''] = parameters
    return this.#numbered(request, next, maxAttempts, decayMinutes, prefix)
  }

  /**
   * Laravel's handleRequestUsingNamedLimiter(): each limit checked and hit in order, under sha1(name + its key), so a
   * limit that refuses leaves the earlier ones counted, as in Laravel. Each is counted before it is compared, so
   * requests at the same moment can't pass it together: a hit over the limit is taken back.
   */
  async #named(request: HttpRequest, next: Next, name: string): Promise<Response> {
    const limiter = inject(RateLimiter)
    const callback = limiter.limiter(name)
    if (callback === undefined) throw new RoutingError(`Rate limiter [${name}] is not defined.`)
    const result = await callback(request)
    const limits = (Array.isArray(result) ? result : [result]).filter((limit: RateLimit) => limit.unlimited !== true)
    if (limits.length === 0) return next(request)
    const keyed = limits.map((limit) => ({ key: sha1(name + limit.key), max: limit.maxAttempts, decay: limit.decaySeconds }))
    for (const limit of keyed) {
      if (await limiter.tooManyAttempts(limit.key, limit.max)) throw await this.#tooMany(limit.key, limit.max)
      if ((await limiter.hit(limit.key, limit.decay)) > limit.max) {
        await limiter.decrement(limit.key, limit.decay)
        throw await this.#tooMany(limit.key, limit.max)
      }
    }
    let response = await next(request)
    for (const limit of keyed) {
      response = withHeaders(response, {
        'X-RateLimit-Limit': String(limit.max),
        'X-RateLimit-Remaining': String(await limiter.remaining(limit.key, limit.max)),
      })
    }
    return response
  }

  async #tooMany(key: string, max: number): Promise<ThrottleRequestsError> {
    const retryAfter = await inject(RateLimiter).availableIn(key)
    return new ThrottleRequestsError({
      'X-RateLimit-Limit': String(max),
      'X-RateLimit-Remaining': '0',
      'Retry-After': String(retryAfter),
      'X-RateLimit-Reset': String(Math.floor(Date.now() / 1000) + retryAfter),
    })
  }

  async #numbered(request: HttpRequest, next: Next, maxAttempts: string, decayMinutes: string, prefix: string): Promise<Response> {
    const max = Number(maxAttempts)
    const decay = Number(decayMinutes)
    if (maxAttempts.trim() === '' || !Number.isInteger(max) || max < 0 || decayMinutes.trim() === '' || !Number.isFinite(decay) || decay <= 0) {
      throw new RoutingError(
        `Invalid throttle parameters "${maxAttempts},${decayMinutes}": use throttle:<maxAttempts>,<decayMinutes>[,<prefix>] or throttle:<name>.`,
      )
    }
    const limiter = inject(RateLimiter)
    const key = prefix + (await this.resolveRequestSignature(request))
    if (await limiter.tooManyAttempts(key, max)) throw await this.#tooMany(key, max)
    // Counted before it is compared, so requests at the same moment can't pass the limit together.
    if ((await limiter.hit(key, Math.round(decay * 60))) > max) {
      await limiter.decrement(key, Math.round(decay * 60))
      throw await this.#tooMany(key, max)
    }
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
