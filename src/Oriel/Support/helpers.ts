import { setTimeout as sleep } from 'node:timers/promises'
import { Application, ConfigRepository, type Abstract } from '@orieljs/contracts'
import { currentContainer, inject } from '@orieljs/container'

export { collect } from '@orieljs/collections'

/** Container methods that must act on the current (request) scope rather than on the root application. */
const SCOPE_METHODS = new Set<PropertyKey>(['make', 'instance', 'bound', 'resolved', 'forgetInstance', 'createScope', 'run'])
const scopedViews = new WeakMap<object, Application>()

/** The application, seen from `scope`: container methods hit the scope, everything else hits the application. */
function viewFrom(scope: object, application: Application): Application {
  let view = scopedViews.get(scope)
  if (view === undefined) {
    view = new Proxy(application, {
      get(target, property) {
        const source: object = SCOPE_METHODS.has(property) ? scope : target
        const member: unknown = Reflect.get(source, property, source)
        return typeof member === 'function' ? member.bind(source) : member
      },
    })
    scopedViews.set(scope, view)
  }
  return view
}

/**
 * The application, or an abstract resolved from the current container.
 * Inside a request scope, app().make()/instance()/… act on that scope, so app().make(X) sees scoped services.
 */
export function app(): Application
export function app<T>(abstract: Abstract<T>): T
export function app<T>(abstract?: Abstract<T>): T | Application {
  if (abstract !== undefined) return inject(abstract)
  const application = inject(Application)
  const current = currentContainer()
  return current === undefined || current === application ? application : viewFrom(current, application)
}

export function config(): ConfigRepository
export function config(values: Record<string, unknown>): void
export function config<T = unknown>(key: string, defaultValue?: T): T
export function config(keyOrValues?: string | Record<string, unknown>, defaultValue?: unknown): unknown {
  const repository = inject(ConfigRepository)
  if (keyOrValues === undefined) return repository
  if (typeof keyOrValues === 'string') return repository.get(keyOrValues, defaultValue)
  repository.set(keyOrValues)
  return undefined
}

export const now = (): Date => new Date()

export const value = <T>(v: T | (() => T)): T => (typeof v === 'function' ? (v as () => T)() : v)

export function tap<T>(target: T, callback: (target: T) => void): T {
  callback(target)
  return target
}

/** Calls fn up to `times` times (attempt numbers are 1-based). Rethrows the last error, or the first one `when` rejects. */
export async function retry<T>(
  times: number,
  fn: (attempt: number) => T | Promise<T>,
  sleepMs: number | ((attempt: number) => number) = 0,
  when?: (error: unknown) => boolean,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn(attempt)
    } catch (error) {
      if (attempt >= times || (when && !when(error))) throw error
      const ms = typeof sleepMs === 'function' ? sleepMs(attempt) : sleepMs
      if (ms > 0) await sleep(ms)
    }
  }
}
