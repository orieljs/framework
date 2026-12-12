import { AuthFactory, ConfigRepository, Session, type HttpRequest, type Middleware, type Next, type HttpResponse } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { AuthenticationError } from '../errors'
import type { SessionGuard } from '../guards/SessionGuard'
import { guestRedirect } from './redirects'

/**
 * Laravel's AuthenticateSession (`auth.session`): a session keeps a keyed hash of the user's password and is signed out
 * when it no longer matches, so a new password ends the other sessions on every session driver. A session with no hash
 * stores one and carries on, so nobody is signed out by upgrading, and the request that changes the password stores the
 * new one, so whoever changed it stays in. A route without a session (a cached page) passes straight through.
 */
export class AuthenticateSession implements Middleware {
  protected readonly auth = inject(AuthFactory)
  protected readonly config = inject(ConfigRepository)

  async handle(request: HttpRequest, next: Next): Promise<HttpResponse | Response> {
    const guard = this.auth.guard() as Partial<SessionGuard>
    if (guard.hasStartedSession?.() !== true) return next(request)
    const session = guard as SessionGuard

    const before = (await session.user())?.getAuthPassword()
    if (before !== undefined && before !== '' && !session.passwordHashMatches()) {
      await session.logoutCurrentDevice()
      inject(Session).flush()
      throw new AuthenticationError('Unauthenticated.', [session.name], request.expectsJson() ? undefined : guestRedirect(request, this.config))
    }

    const response = await next(request)
    session.keepPasswordHash(before)
    return response
  }
}
