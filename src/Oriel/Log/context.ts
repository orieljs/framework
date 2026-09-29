import { currentContainer } from '@orieljs/container'

/** Used as the WeakMap key when there is no current container at all (context added outside any scope). */
const rootKey: object = {}

/**
 * Log context, keyed by the current scope. `Application.handle()` creates a fresh child container per request
 * (`this.createScope()`) and runs the kernel inside `scope.run(...)`, so `currentContainer()` returns a distinct
 * object per in-flight request; two concurrent requests never share a key here, so context added during one never
 * leaks into the other. Outside of any scope (CLI, boot), everything shares `rootKey`.
 */
const contexts = new WeakMap<object, Record<string, unknown>>()

/** Merges `context` into the log context for the current scope (Laravel's `Log::withContext()`). */
export function mergeLogContext(context: Record<string, unknown>): void {
  const key = currentContainer() ?? rootKey
  contexts.set(key, { ...contexts.get(key), ...context })
}

/** The merged log context for the current scope, or `{}` if none has been added. */
export function currentLogContext(): Record<string, unknown> {
  return contexts.get(currentContainer() ?? rootKey) ?? {}
}
