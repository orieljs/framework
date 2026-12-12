import { currentContainer, inject } from '@orieljs/container'
import { ConfigRepository, UrlGenerator, type HttpRequest, type Middleware, type Next } from '@orieljs/contracts'
import { HttpResponse } from '@orieljs/support'
import { redirectTo } from '../middleware/redirect'
import { guestRedirect } from '../middleware/redirects'
import { TwoFactorManager } from './TwoFactorManager'

/**
 * `two-factor.challenge`: the challenge page's routes, open only to a login waiting for its second factor. Anyone else
 * is sent to log in (401 for JSON), as Fortify's redirect to `login`: the page they asked for before logging in is
 * left as the one they land on, not the challenge.
 */
export class TwoFactorChallenge implements Middleware {
  async handle(request: HttpRequest, next: Next): Promise<HttpResponse | Response> {
    if ((await inject(TwoFactorManager).challenge()) !== undefined) return next(request)
    if (request.expectsJson()) return new HttpResponse(JSON.stringify({ message: 'Log in first.' }), { status: 401, headers: { 'content-type': 'application/json' } })
    const container = currentContainer()!
    const configured = container.bound(ConfigRepository) ? guestRedirect(request, container.make(ConfigRepository)) : undefined
    const urls = container.bound(UrlGenerator) ? container.make(UrlGenerator) : undefined
    return redirectTo(container, request, configured ?? (urls?.hasRoute('login') ? urls.route('login') : '/login'))
  }
}
