import { Application, ConfigRepository, type HttpRequest, type Middleware, type HttpResponse, type Next } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { HttpException } from '../errors'

/** What `withMiddleware((m) => m.trustHosts(options))` stores in config('http.trusted_hosts'). */
export interface TrustHostsOptions {
  /** Host names (whole, any case) and patterns to answer, or a function that returns them. */
  at?: Array<string | RegExp> | (() => Array<string | RegExp>)
  /** Also answer APP_URL's host and its subdomains (default true; the whole list without `at`). */
  subdomains?: boolean
}

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Laravel's TrustHosts: answers only the hosts the app trusts, so a forged `Host` header can't make a reset link point
 * elsewhere. A request for another host is a 404, "Bad hostname provided.", through the exception handler. The host
 * checked is the request URL's, so a trusted proxy's `X-Forwarded-Host`. Off in `local` and while the app runs its
 * tests, as Laravel's.
 */
export class TrustHosts implements Middleware {
  async handle(request: HttpRequest, next: Next): Promise<HttpResponse> {
    const container = currentContainer()
    const app = container?.bound(Application) ? container.make(Application) : undefined
    if (app !== undefined && !app.environment('local') && !app.runningUnitTests()) {
      const host = new URL(request.url()).hostname.toLowerCase()
      if (!this.hosts().some((trusted) => (typeof trusted === 'string' ? trusted.toLowerCase() === host : trusted.test(host)))) {
        throw new HttpException(404, 'Bad hostname provided.')
      }
    }
    return next(request)
  }

  /** The trusted hosts and patterns (Laravel's hosts()). */
  hosts(): Array<string | RegExp> {
    const container = currentContainer()
    const config = container?.bound(ConfigRepository) ? container.make(ConfigRepository) : undefined
    const options = config?.get<TrustHostsOptions>('http.trusted_hosts') ?? {}
    const listed = typeof options.at === 'function' ? options.at() : (options.at ?? [])
    const hosts = [...listed]
    if (options.at === undefined || options.subdomains !== false) {
      const appHost = this.#applicationHost(config?.get<string>('app.url'))
      if (appHost !== undefined) hosts.push(new RegExp(`^(.+\\.)?${escape(appHost)}$`, 'i'))
    }
    return hosts
  }

  #applicationHost(url: string | undefined): string | undefined {
    if (url === undefined || url === '') return undefined
    try {
      return new URL(url).hostname.toLowerCase()
    } catch {
      return undefined
    }
  }
}
