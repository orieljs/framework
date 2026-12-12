import { AuthFactory, Container, UrlGenerator, type HttpRequest, type Middleware, type Next, type HttpResponse } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { AuthorizationError } from '../errors'
import { redirectTo } from './redirect'

/** Laravel's EnsureEmailIsVerified (`verified`, `verified:route.name`). */
export class EnsureEmailIsVerified implements Middleware {
  protected readonly auth = inject(AuthFactory)
  readonly #container = inject(Container)

  async handle(request: HttpRequest, next: Next, redirectToRoute?: string): Promise<HttpResponse | Response> {
    const user = (await this.auth.guard().user()) as { hasVerifiedEmail?(): boolean } | undefined
    if (user === undefined || (typeof user.hasVerifiedEmail === 'function' && !user.hasVerifiedEmail())) {
      if (request.expectsJson()) throw new AuthorizationError('Your email address is not verified.', 403)
      return redirectTo(this.#container, request, this.#noticeUrl(redirectToRoute ?? 'verification.notice'), true)
    }
    return next(request)
  }

  #noticeUrl(route: string): string {
    if (this.#container.bound(UrlGenerator)) {
      const url = this.#container.make(UrlGenerator)
      if (url.hasRoute(route)) return url.route(route)
    }
    return '/email/verify'
  }
}
