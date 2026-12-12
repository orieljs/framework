import { ConfigRepository, Container, Session, UrlGenerator, type HttpRequest, type Middleware, type Next } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { HttpResponse } from '@orieljs/support'
import { redirectTo } from './redirect'

/**
 * Laravel's RequirePassword (`password.confirm`, `password.confirm:route.name,seconds`): the request passes while the
 * password was confirmed (the session's `auth.password_confirmed_at`, in Unix seconds) within `auth.password_timeout`
 * seconds. Otherwise a JSON request (a Live update too) gets 423, and a page goes to confirm it, remembering where it was.
 */
export class RequirePassword implements Middleware {
  readonly #container = inject(Container)

  async handle(request: HttpRequest, next: Next, redirectToRoute?: string, passwordTimeoutSeconds?: string): Promise<HttpResponse | Response> {
    if (this.#confirmed(passwordTimeoutSeconds)) return next(request)
    if (request.expectsJson()) {
      return new HttpResponse(JSON.stringify({ message: 'Password confirmation required.' }), { status: 423, headers: { 'content-type': 'application/json' } })
    }
    return redirectTo(this.#container, request, this.#confirmUrl(redirectToRoute || 'password.confirm'), true)
  }

  #confirmed(passwordTimeoutSeconds: string | undefined): boolean {
    const confirmedAt = Number(this.#container.make(Session).get('auth.password_confirmed_at', 0))
    const timeout = Number(passwordTimeoutSeconds || this.#container.make(ConfigRepository).get('auth.password_timeout', 10800))
    return Math.floor(Date.now() / 1000) - confirmedAt <= timeout
  }

  #confirmUrl(route: string): string {
    if (this.#container.bound(UrlGenerator)) {
      const url = this.#container.make(UrlGenerator)
      if (url.hasRoute(route)) return url.route(route)
    }
    return '/confirm-password'
  }
}
