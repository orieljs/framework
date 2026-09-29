import type { HttpRequest, Middleware, Next } from '@orieljs/contracts'
import { IncomingRequest } from '../IncomingRequest'

/** Laravel's trim: whitespace plus BOM, zero-width space and left-to-right mark. */
const TRIM = /^[\s\uFEFF\u200B\u200E]+|[\s\uFEFF\u200B\u200E]+$/g

/** Trims every string in the query and body, except password fields (Laravel's TrimStrings). */
export class TrimStrings implements Middleware {
  /** Dotted input keys left untouched. Override in a subclass to change. */
  protected except: string[] = ['current_password', 'password', 'password_confirmation']

  async handle(request: HttpRequest, next: Next): Promise<Response> {
    if (request instanceof IncomingRequest) {
      request.transformInput((key, value) =>
        typeof value === 'string' && !this.except.includes(key) ? value.replace(TRIM, '') : value,
      )
    }
    return next(request)
  }
}
