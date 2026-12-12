import {
  Application,
  ConfigRepository,
  Container,
  Encrypter,
  Session,
  type HttpRequest,
  type Middleware,
  type HttpResponse,
  type Next,
} from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { Str } from '@orieljs/support'
import { equals } from '../equals'
import { TokenMismatchError } from '../errors'
import type { SessionConfig } from '../SessionManager'
import { attachCookie, sessionCookie } from './cookies'

/**
 * Laravel's VerifyCsrfToken (ValidateCsrfToken). Reads pass; writes need the session token as `_token`,
 * `X-CSRF-TOKEN` or the encrypted `X-XSRF-TOKEN` header. Paths in `except` and config('http.csrf_except') skip the
 * check. Every passing response gets the `XSRF-TOKEN` cookie (readable by JavaScript).
 */
export class VerifyCsrfToken implements Middleware {
  /** URIs (wildcards allowed) excluded from the check, in addition to config('http.csrf_except'). */
  protected except: string[] = []

  /** Whether to send the XSRF-TOKEN cookie. */
  protected addHttpCookie = true

  readonly #container = inject(Container)
  readonly #config = inject(ConfigRepository)

  async handle(request: HttpRequest, next: Next): Promise<HttpResponse> {
    if (this.isReading(request) || this.runningUnitTests() || this.inExceptArray(request) || this.tokensMatch(request)) {
      const response = await next(request)
      return this.addHttpCookie ? this.addCookieToResponse(response, request) : response
    }
    throw new TokenMismatchError()
  }

  protected isReading(request: HttpRequest): boolean {
    return ['HEAD', 'GET', 'OPTIONS'].includes(request.method().toUpperCase())
  }

  protected runningUnitTests(): boolean {
    if (!this.#container.bound(Application)) return false
    const app = this.#container.make(Application)
    return app.runningInConsole() && app.runningUnitTests()
  }

  protected inExceptArray(request: HttpRequest): boolean {
    const configured = this.#config.get<unknown>('http.csrf_except', [])
    const patterns = [...this.except, ...(Array.isArray(configured) ? configured.map(String) : [])]
    return patterns.some((pattern) => {
      const trimmed = pattern === '/' ? pattern : pattern.replace(/^\/+|\/+$/g, '')
      return Str.is(trimmed, request.fullUrl()) || request.is(trimmed)
    })
  }

  protected tokensMatch(request: HttpRequest): boolean {
    const sessionToken = this.#container.make(Session).token()
    const token = this.getTokenFromRequest(request)
    return typeof sessionToken === 'string' && typeof token === 'string' && token !== '' && equals(sessionToken, token)
  }

  protected getTokenFromRequest(request: HttpRequest): string | undefined {
    const input = request.input<unknown>('_token')
    const token = (typeof input === 'string' && input !== '' ? input : undefined) ?? request.header('X-CSRF-TOKEN')
    if (token !== undefined && token !== '') return token
    const header = request.header('X-XSRF-TOKEN')
    if (header === undefined || header === '' || !this.#container.bound(Encrypter)) return undefined
    try {
      // The XSRF-TOKEN cookie was encrypted by EncryptCookies with its name prefix (40 hex chars + '|').
      return this.#container.make(Encrypter).decrypt<string>(header, false).slice(41)
    } catch {
      return undefined
    }
  }

  protected addCookieToResponse(response: HttpResponse, request: HttpRequest): HttpResponse {
    const token = this.#container.make(Session).token()
    // No token (e.g. invalidate() without regenerateToken()): skip rather than queue a literal "undefined" value.
    if (!token) return response
    const config = this.#config.get<SessionConfig>('session', {})
    return attachCookie(
      response,
      sessionCookie(config, { name: 'XSRF-TOKEN', value: token, httpOnly: false }, request),
    )
  }
}
