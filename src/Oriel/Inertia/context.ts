import { HttpRequest, Session, type Container } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'

/** The current container when it is a request scope (Http binds HttpRequest only there). */
export function requestScope(): Container | undefined {
  const container = currentContainer()
  return container !== undefined && container.bound(HttpRequest) ? container : undefined
}

export function currentRequest(): HttpRequest | undefined {
  return requestScope()?.make(HttpRequest)
}

/** The request's session, or undefined outside a request or when no Session provider is registered. */
export function optionalSession(): Session | undefined {
  const scope = requestScope()
  return scope?.bound(Session) ? scope.make(Session) : undefined
}

/** Is this an Inertia visit (X-Inertia header)? */
export function isInertiaRequest(request: HttpRequest): boolean {
  const value = request.header('X-Inertia')
  return value !== undefined && value !== '' && value !== 'false'
}

/** Laravel's Request::prefetch(): Purpose, Sec-Purpose or X-Moz is 'prefetch'. */
export function isPrefetch(request: HttpRequest): boolean {
  return ['Purpose', 'Sec-Purpose', 'X-Moz'].some((name) => request.header(name)?.toLowerCase() === 'prefetch')
}

/**
 * A copy of `response` with another status and/or extra headers. Web Responses have a read-only status and may
 * have immutable headers (Response.redirect()), so this always builds a new one around the same body.
 */
export function rebuild(response: Response, changes: { status?: number; headers?: Record<string, string> }): Response {
  const headers = new Headers(response.headers)
  for (const [name, value] of Object.entries(changes.headers ?? {})) headers.set(name, value)
  const status = changes.status ?? response.status
  return new Response(response.body, {
    status,
    statusText: status === response.status ? response.statusText : '',
    headers,
  })
}

export function isRedirect(response: Response): boolean {
  return [201, 301, 302, 303, 307, 308].includes(response.status) && response.headers.has('Location')
}
