import type { AuthFactory, Authenticatable, ExceptionHandler, View, ViewFactory, HttpResponse } from '@orieljs/contracts'

/** Forwards every property to `target`, with methods bound to it; `overrides` replace single members. */
function forward<T extends object>(target: T, overrides: Partial<Record<PropertyKey, unknown>>, before?: () => void): T {
  return new Proxy(target, {
    get(object, property) {
      before?.()
      if (Object.hasOwn(overrides, property)) return overrides[property]
      const value: unknown = Reflect.get(object, property, object)
      return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(object) : value
    },
  })
}

/** The request scope's ViewFactory: records every view made, so TestResponse can assert on it (assertViewIs/Has). */
export function recordingViewFactory(factory: ViewFactory, views: View[]): ViewFactory {
  return forward(factory, {
    make(name: string, data?: Record<string, unknown>): View {
      const view = factory.make(name, data)
      views.push(view)
      return view
    },
  })
}

/**
 * The request scope's ExceptionHandler: records the error it renders (for failure messages and
 * withoutExceptionHandling()), then renders it as usual.
 */
export function recordingExceptionHandler(handler: ExceptionHandler, record: (error: unknown) => void): ExceptionHandler {
  return forward(handler, {
    async render(request: unknown, error: unknown): Promise<HttpResponse> {
      record(error)
      return handler.render(request, error)
    },
  })
}

/**
 * The request scope's AuthFactory for actingAs(): the users are put on the scope's guards the first time
 * anything touches auth. That is after the kernel bound HttpRequest, so request.user() sees them too.
 * `onApply` runs when that happens, so the client knows to read the guards back after the request.
 */
export function actingAsAuthFactory(
  auth: AuthFactory,
  users: Map<string | undefined, Authenticatable>,
  defaultGuard: string | undefined,
  onApply?: () => void,
): AuthFactory {
  let applied = false
  const apply = () => {
    if (applied) return
    applied = true
    if (defaultGuard !== undefined) auth.shouldUse(defaultGuard)
    for (const [guard, user] of users) auth.guard(guard).setUser(user)
    onApply?.()
  }
  return forward(auth, {}, apply)
}
