import {
  ConfigRepository,
  MaintenanceMode,
  RoutingPaths,
  type Container,
  type HttpRequest,
  type MaintenanceModeData,
  type Middleware,
  type Next,
} from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { HttpResponse } from '@orieljs/support'
import { HttpException } from '../errors'
import { BYPASS_COOKIE, BYPASS_SECONDS, bypassCookieValue, isValidBypassCookie } from '../maintenance/bypassCookie'

const trimSlashes = (path: string) => (path === '/' ? path : path.replace(/^\/+|\/+$/g, ''))

/**
 * Laravel's PreventRequestsDuringMaintenance: while `oriel down` is in effect, answers every request with the 503 page
 * (the app's errors/503.tsx, else Oriel's), the `--render`ed template or the `--redirect`, except the health route, the
 * paths `except` lists, and a browser holding the bypass cookie that `/<secret>` sets.
 */
export class PreventRequestsDuringMaintenance implements Middleware {
  /** Paths that answer while the app is down, as `request.is()` patterns. Override in a subclass to add some. */
  protected except: string[] = []

  async handle(request: HttpRequest, next: Next): Promise<HttpResponse> {
    const container = currentContainer()
    if (container === undefined || !container.bound(MaintenanceMode)) return next(request)
    const mode = container.make(MaintenanceMode)
    if (!(await mode.active())) return next(request)
    if (this.inExceptArray(request, container)) return next(request)

    const data: MaintenanceModeData = (await mode.data()) ?? { status: 503 }
    if (data.secret !== undefined && request.path() === data.secret) return this.bypassResponse(request, data.secret, container)
    if (data.secret !== undefined && isValidBypassCookie(request.cookie(BYPASS_COOKIE), data.secret)) return next(request)

    if (data.redirect !== undefined) {
      const path = trimSlashes(data.redirect)
      if (request.path() !== path) return redirectTo(request, path)
    }
    const headers = this.headers(data)
    if (data.template !== undefined) {
      return new HttpResponse(data.template, { status: data.status ?? 503, headers: { ...headers, 'content-type': 'text/html; charset=utf-8' } })
    }
    throw new HttpException(data.status ?? 503, 'Service Unavailable', headers)
  }

  /** The health route, the subclass's `except`, and `withMiddleware((m) => m.preventRequestsDuringMaintenance({ except }))`'s. */
  protected inExceptArray(request: HttpRequest, container: Container): boolean {
    const configured = container.bound(ConfigRepository) ? container.make(ConfigRepository).get<string[]>('http.maintenance_except', []) : []
    const health = container.bound(RoutingPaths) ? container.make(RoutingPaths).health : undefined
    const paths = [...this.except, ...(configured ?? []), ...(health === undefined ? [] : [health])]
    return paths.some((path) => {
      const pattern = trimSlashes(path)
      return request.fullUrl() === path || request.is(pattern)
    })
  }

  protected headers(data: MaintenanceModeData): Record<string, string> {
    const headers: Record<string, string> = {}
    if (data.retry !== undefined) headers['Retry-After'] = String(data.retry)
    if (data.refresh !== undefined) headers.Refresh = String(data.refresh)
    return headers
  }

  /** A 302 to `/` with the bypass cookie, on the session's path and domain, `Secure` on an https request. */
  protected bypassResponse(request: HttpRequest, secret: string, container: Container): HttpResponse {
    const config = container.bound(ConfigRepository) ? container.make(ConfigRepository) : undefined
    const path = config?.get<string>('session.path', '/') ?? '/'
    const domain = config?.get<string | null>('session.domain', null) ?? null
    const { value, expiresAt } = bypassCookieValue(secret)
    const cookie = [
      `${BYPASS_COOKIE}=${encodeURIComponent(value)}`,
      `Expires=${new Date(expiresAt * 1000).toUTCString()}`,
      `Max-Age=${BYPASS_SECONDS}`,
      `Path=${path}`,
      ...(domain ? [`Domain=${domain}`] : []),
      ...(request.url().startsWith('https:') ? ['Secure'] : []),
      'HttpOnly',
      'SameSite=Lax',
    ].join('; ')
    const response = redirectTo(request, '/')
    response.headers.append('Set-Cookie', cookie)
    return response
  }
}

function redirectTo(request: HttpRequest, path: string): HttpResponse {
  const origin = new URL(request.url()).origin
  return new HttpResponse(null, { status: 302, headers: { Location: path === '/' ? `${origin}/` : `${origin}/${path}` } })
}
