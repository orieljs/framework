import { CookieJar, HttpRequest, Session, type Container } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'

/** The current container, only when it is a request scope (the kernel binds HttpRequest there). */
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

export function optionalCookieJar(): CookieJar | undefined {
  const scope = requestScope()
  return scope?.bound(CookieJar) ? scope.make(CookieJar) : undefined
}
