import { UrlGenerator, type HeadersInit, type Redirector } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { currentRequest, optionalSession } from './context'
import { HttpRedirectResponse } from './HttpRedirectResponse'

/**
 * A URL's path, query and fragment: '/dashboard?tab=1' (the intended URL is stored like this). Leading slashes
 * collapse to one, so '//evil.com/x' can never be read back as a protocol-relative URL.
 */
function pathOf(url: string): string {
  let parsed: URL
  try {
    parsed = new URL(url, 'http://localhost')
  } catch {
    return '/'
  }
  return `${parsed.pathname.replace(/^\/+/, '/')}${parsed.search}${parsed.hash}`
}

/** Laravel's Redirector. Stateless: the URL generator and session come from the current container. */
export class HttpRedirector implements Redirector {
  to(path: string, status = 302, headers?: HeadersInit): HttpRedirectResponse {
    return new HttpRedirectResponse(inject(UrlGenerator).to(path), status, headers)
  }

  route(name: string, parameters?: unknown, status = 302): HttpRedirectResponse {
    return new HttpRedirectResponse(inject(UrlGenerator).route(name, parameters), status)
  }

  back(fallback?: string, status = 302): HttpRedirectResponse {
    return new HttpRedirectResponse(inject(UrlGenerator).previous(fallback), status)
  }

  /** Pulls url.intended from the session (put there by guest()), else goes to `fallback`. */
  intended(fallback = '/', status = 302): HttpRedirectResponse {
    const path = optionalSession()?.pull<string | undefined>('url.intended') ?? fallback
    return this.to(path, status)
  }

  away(url: string, status = 302): HttpRedirectResponse {
    return new HttpRedirectResponse(url, status)
  }

  /**
   * Remembers where a guest was going (a GET page, else the previous URL), then redirects to `path`. Only the path
   * is stored, so intended() goes back on whichever host serves the app, and never to another site's Referer.
   */
  guest(path: string, status = 302): HttpRedirectResponse {
    const session = optionalSession()
    const request = currentRequest()
    if (session !== undefined) {
      const intended =
        request !== undefined && request.method() === 'GET' && !request.expectsJson()
          ? request.fullUrl()
          : inject(UrlGenerator).previous()
      session.put('url.intended', pathOf(intended))
    }
    return this.to(path, status)
  }

  setIntendedUrl(url: string): void {
    optionalSession()?.put('url.intended', url)
  }

  refresh(status = 302): HttpRedirectResponse {
    return this.to(currentRequest()?.fullUrl() ?? inject(UrlGenerator).current(), status)
  }
}
