import { Application, Session } from '@orieljs/contracts'
import { currentContainer, inject } from '@orieljs/container'
import { facade } from '@orieljs/support'
import { SessionManager, type SessionHandlerFactory } from './SessionManager'
import { errorBagFrom, type SessionMessageBag } from './ViewErrorBag'

/**
 * The current scope's session, or undefined where there is none: no container, no Session binding, or the
 * application itself (a console command, schedule:run, a mail view rendered outside a request). Session is scoped,
 * so resolving it on the application would throw.
 */
function scopeSession(): Session | undefined {
  const container = currentContainer()
  if (container === undefined || !container.bound(Session)) return undefined
  if (container.bound(Application) && (container.make(Application) as unknown) === container) return undefined
  return container.make(Session)
}

/** The Session facade (the current request's session). `Session.extend()` registers a custom driver. */
export const SessionFacade = facade(Session, {
  extend: (driver: string, factory: SessionHandlerFactory): SessionManager => inject(SessionManager).extend(driver, factory),
})

/** session(): the store; session(key, default?): a value; session({ key: value }): put values. */
export function session(): Session
export function session(values: Record<string, unknown>): void
export function session<T = unknown>(key: string, defaultValue?: T): T
export function session(key?: string | Record<string, unknown>, defaultValue?: unknown): unknown {
  const store = inject(Session)
  if (key === undefined) return store
  if (typeof key === 'string') return store.get(key, defaultValue)
  store.put(key)
  return undefined
}

/** old(key?, default?): input flashed by the previous request (Laravel's old()). The default outside a request. */
export function old<T = unknown>(key?: string, defaultValue?: T): T {
  const store = scopeSession()
  return store === undefined ? (defaultValue as T) : store.getOldInput<T>(key, defaultValue)
}

/** csrfToken(): the session's CSRF token (Laravel's csrf_token()). */
export function csrfToken(): string {
  return inject(Session).token()
}

/**
 * errors(bag?): the validation errors flashed by the previous request, as a MessageBag. Empty outside a request,
 * so views rendered from a console command or a job (mail, TSX) can call it safely.
 */
export function errors(bag = 'default'): SessionMessageBag {
  return errorBagFrom(scopeSession()?.get('errors'), bag)
}
