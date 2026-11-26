import { Application, HttpRequest, LogManager } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'

const warned = new WeakMap<object, Set<string>>()
let quiet = 0

/**
 * Warns, once per app and per kind, that a change made inside a request reaches every request: `config()` writes,
 * `app().bind()` and its kin, `View.share()`. Only in the `local` environment and inside a request scope (one with
 * the request bound); at `warning` through the log when it's bound, else on the console.
 */
export function warnProcessWide(what: string, hint: string): void {
  if (quiet > 0) return
  const scope = currentContainer()
  if (scope === undefined || !scope.bound(HttpRequest) || !scope.bound(Application)) return
  const app = scope.make(Application)
  if (!app.environment('local')) return
  let seen = warned.get(app)
  if (seen === undefined) warned.set(app, (seen = new Set()))
  if (seen.has(what)) return
  seen.add(what)
  const message = `${what} inside a request changes it for every request, not only this one: ${hint}.`
  if (scope.bound(LogManager)) scope.make(LogManager).warning(message)
  else console.warn(message)
}

/** Runs `fn` without process-wide warnings: Oriel's own writes, such as a provider's config defaults. */
export function withoutProcessWideWarnings<T>(fn: () => T): T {
  quiet++
  try {
    return fn()
  } finally {
    quiet--
  }
}
