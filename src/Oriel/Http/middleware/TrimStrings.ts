import { ConfigRepository, type HttpRequest, type Middleware, type HttpResponse, type Next } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { IncomingRequest } from '../IncomingRequest'

/** Laravel's trim: whitespace plus BOM, zero-width space and left-to-right mark. */
const TRIM = /^[\s\uFEFF\u200B\u200E]+|[\s\uFEFF\u200B\u200E]+$/g

type Skip = (request: HttpRequest) => boolean

/**
 * Trims every string in the query and body, except password fields (Laravel's TrimStrings). An app adds fields, or
 * callbacks that leave a whole request untouched, with `withMiddleware((m) => m.trimStrings({ except }))`, stored in
 * config('http.trim_strings_except'); `TrimStrings.skipWhen()` adds a callback for every app in the process.
 */
export class TrimStrings implements Middleware {
  static #skip: Skip[] = []

  /** Dotted input keys left untouched. Override in a subclass to change. */
  protected except: string[] = ['current_password', 'password', 'password_confirmation']

  /** Leaves a request untouched when the callback returns true, in every app until flushState() (Laravel's skipWhen()). */
  static skipWhen(callback: Skip): void {
    TrimStrings.#skip.push(callback)
  }

  /** Forgets the skipWhen() callbacks. */
  static flushState(): void {
    TrimStrings.#skip = []
  }

  async handle(request: HttpRequest, next: Next): Promise<HttpResponse> {
    if (request instanceof IncomingRequest) {
      const configured = configuredExceptions('http.trim_strings_except')
      const skips = [...TrimStrings.#skip, ...configured.filter((entry): entry is Skip => typeof entry === 'function')]
      if (!skips.some((skip) => skip(request))) {
        const except = [...this.except, ...configured.filter((entry): entry is string => typeof entry === 'string')]
        request.transformInput((key, value) => (typeof value === 'string' && !except.includes(key) ? value.replace(TRIM, '') : value))
      }
    }
    return next(request)
  }
}

/** The current app's exceptions from config, or none without a config repository (a bare kernel). */
export function configuredExceptions(key: string): Array<string | Skip> {
  const container = currentContainer()
  if (container === undefined || !container.bound(ConfigRepository)) return []
  return container.make(ConfigRepository).get<Array<string | Skip>>(key, []) ?? []
}
