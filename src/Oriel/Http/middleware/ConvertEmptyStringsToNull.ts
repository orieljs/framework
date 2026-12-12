import type { HttpRequest, HttpResponse, Middleware, Next } from '@orieljs/contracts'
import { IncomingRequest } from '../IncomingRequest'
import { configuredExceptions } from './TrimStrings'

type Skip = (request: HttpRequest) => boolean

/**
 * '' becomes null in the query and body, so `nullable` validation behaves as in Laravel. Callbacks that leave a whole
 * request untouched come from `withMiddleware((m) => m.convertEmptyStringsToNull({ except }))`, stored in
 * config('http.convert_empty_strings_except'), and from `ConvertEmptyStringsToNull.skipWhen()` for every app.
 */
export class ConvertEmptyStringsToNull implements Middleware {
  static #skip: Skip[] = []

  /** Leaves a request untouched when the callback returns true, in every app until flushState() (Laravel's skipWhen()). */
  static skipWhen(callback: Skip): void {
    ConvertEmptyStringsToNull.#skip.push(callback)
  }

  /** Forgets the skipWhen() callbacks. */
  static flushState(): void {
    ConvertEmptyStringsToNull.#skip = []
  }

  async handle(request: HttpRequest, next: Next): Promise<HttpResponse> {
    if (request instanceof IncomingRequest) {
      const configured = configuredExceptions('http.convert_empty_strings_except').filter((entry): entry is Skip => typeof entry === 'function')
      if (![...ConvertEmptyStringsToNull.#skip, ...configured].some((skip) => skip(request))) {
        request.transformInput((_key, value) => (value === '' ? null : value))
      }
    }
    return next(request)
  }
}
