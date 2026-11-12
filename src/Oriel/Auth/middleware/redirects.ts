import type { ConfigRepository, HttpRequest } from '@orieljs/contracts'

/** Where a guest goes: config('http.redirect_guests_to') (set by withMiddleware(m => m.redirectGuestsTo(...))); Http falls back to route('login'). */
export function guestRedirect(request: HttpRequest, config: ConfigRepository): string | undefined {
  const target = config.get<unknown>('http.redirect_guests_to')
  if (typeof target === 'function') return String((target as (r: HttpRequest) => string)(request))
  return typeof target === 'string' && target !== '' ? target : undefined
}
