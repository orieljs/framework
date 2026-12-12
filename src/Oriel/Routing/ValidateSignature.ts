import { UrlGenerator, type HttpRequest, type Middleware, type HttpResponse, type Next } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { InvalidUrlSignatureError } from './errors'

/**
 * Laravel's ValidateSignature (`signed`, `signed:relative`): the request URL must carry a valid, unexpired
 * signature from URL.signedRoute()/temporarySignedRoute(), else 403. `relative` checks a path-only signature.
 */
export class ValidateSignature implements Middleware {
  async handle(request: HttpRequest, next: Next, ...parameters: string[]): Promise<HttpResponse> {
    const absolute = parameters[0] !== 'relative'
    if (inject(UrlGenerator).hasValidSignature(request, absolute)) return next(request)
    throw new InvalidUrlSignatureError()
  }
}
