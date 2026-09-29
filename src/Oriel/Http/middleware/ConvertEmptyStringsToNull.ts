import type { HttpRequest, Middleware, Next } from '@orieljs/contracts'
import { IncomingRequest } from '../IncomingRequest'

/** '' becomes null in the query and body, so `nullable` validation behaves as in Laravel. */
export class ConvertEmptyStringsToNull implements Middleware {
  async handle(request: HttpRequest, next: Next): Promise<Response> {
    if (request instanceof IncomingRequest) request.transformInput((_key, value) => (value === '' ? null : value))
    return next(request)
  }
}
