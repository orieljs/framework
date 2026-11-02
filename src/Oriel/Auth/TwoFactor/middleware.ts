import { inject } from '@orieljs/container'
import type { HttpRequest, Middleware, Next } from '@orieljs/contracts'
import { AuthenticationError } from '../errors'
import { TwoFactorManager } from './TwoFactorManager'

/** `two-factor.challenge`: the challenge page's routes, open only to a login waiting for its second factor. */
export class TwoFactorChallenge implements Middleware {
  async handle(request: HttpRequest, next: Next): Promise<Response> {
    if ((await inject(TwoFactorManager).challenge()) === undefined) throw new AuthenticationError('Log in first.')
    return next(request)
  }
}
