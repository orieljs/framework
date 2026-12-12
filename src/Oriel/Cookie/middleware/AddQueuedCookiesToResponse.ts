import { CookieJar, type HttpRequest, type HttpResponse, type Middleware, type Next } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { serializeCookie, withHeaders } from '../serialize'

/** Laravel's AddQueuedCookiesToResponse: writes the request's queued cookies as Set-Cookie headers. */
export class AddQueuedCookiesToResponse implements Middleware {
  readonly #jar = inject(CookieJar)

  async handle(request: HttpRequest, next: Next): Promise<HttpResponse> {
    const response = await next(request)
    const cookies = this.#jar.queued()
    if (cookies.length === 0) return response
    return withHeaders(response, (headers) => {
      for (const cookie of cookies) headers.append('Set-Cookie', serializeCookie(cookie))
    })
  }
}
