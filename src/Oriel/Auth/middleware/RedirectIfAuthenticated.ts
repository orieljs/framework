import { AuthFactory, ConfigRepository, Container, UrlGenerator, type HttpRequest, type Middleware, type Next, type HttpResponse } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { redirectTo } from './redirect'

/** Laravel's RedirectIfAuthenticated (`guest`): signed-in users are sent to their home page. */
export class RedirectIfAuthenticated implements Middleware {
  protected readonly auth = inject(AuthFactory)
  protected readonly config = inject(ConfigRepository)
  readonly #container = inject(Container)

  async handle(request: HttpRequest, next: Next, ...guards: string[]): Promise<HttpResponse | Response> {
    for (const guard of guards.length === 0 ? [undefined] : guards) {
      if (await this.auth.guard(guard).check()) return redirectTo(this.#container, request, this.redirectTo(request))
    }
    return next(request)
  }

  /** config('http.redirect_users_to'), then route('dashboard'), then route('home'), then '/'. */
  protected redirectTo(request: HttpRequest): string {
    const target = this.config.get<unknown>('http.redirect_users_to')
    if (typeof target === 'function') return String((target as (r: HttpRequest) => string)(request))
    if (typeof target === 'string' && target !== '') return target
    if (this.#container.bound(UrlGenerator)) {
      const url = this.#container.make(UrlGenerator)
      for (const name of ['dashboard', 'home']) if (url.hasRoute(name)) return url.route(name)
    }
    return '/'
  }
}
