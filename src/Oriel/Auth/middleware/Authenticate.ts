import { AuthFactory, ConfigRepository, type HttpRequest, type Middleware, type Next } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { AuthenticationError } from '../errors'

/**
 * Laravel's Authenticate middleware (`auth`, `auth:web,token`). The first guard that has a user becomes the default
 * guard for the request; otherwise an AuthenticationError (401, or a redirect to the login page) is thrown.
 */
export class Authenticate implements Middleware {
  protected readonly auth = inject(AuthFactory)
  protected readonly config = inject(ConfigRepository)

  async handle(request: HttpRequest, next: Next, ...guards: string[]): Promise<Response> {
    await this.authenticate(request, guards)
    return next(request)
  }

  protected async authenticate(request: HttpRequest, guards: string[]): Promise<void> {
    for (const guard of guards.length === 0 ? [undefined] : guards) {
      if (await this.auth.guard(guard).check()) {
        if (guard !== undefined) this.auth.shouldUse(guard)
        return
      }
    }
    this.unauthenticated(request, guards)
  }

  protected unauthenticated(request: HttpRequest, guards: string[]): never {
    throw new AuthenticationError('Unauthenticated.', guards, request.expectsJson() ? undefined : this.redirectTo(request))
  }

  /** config('http.redirect_guests_to') (set by withMiddleware(m => m.redirectGuestsTo(...))); Http falls back to route('login'). */
  protected redirectTo(request: HttpRequest): string | undefined {
    const target = this.config.get<unknown>('http.redirect_guests_to')
    if (typeof target === 'function') return String((target as (r: HttpRequest) => string)(request))
    return typeof target === 'string' && target !== '' ? target : undefined
  }
}
