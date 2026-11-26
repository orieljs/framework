import { setTimeout as sleep } from 'node:timers/promises'
import { Application, ConfigRepository, ExceptionHandler, type Abstract } from '@orieljs/contracts'
import { currentContainer, inject } from '@orieljs/container'
import { warnProcessWide } from './processWide'

export { collect } from '@orieljs/collections'

/** Container methods that must act on the current (request) scope rather than on the root application. */
const SCOPE_METHODS = new Set<PropertyKey>(['make', 'instance', 'bound', 'resolved', 'forgetInstance', 'createScope', 'run'])
/** Methods that change the application for every request: app() warns when a request calls them. */
const PROCESS_WIDE_METHODS = new Set<PropertyKey>(['bind', 'singleton', 'extend'])
const scopedViews = new WeakMap<object, Application>()

/** The application, seen from `scope`: container methods hit the scope, everything else hits the application. */
function viewFrom(scope: object, application: Application): Application {
  let view = scopedViews.get(scope)
  if (view === undefined) {
    view = new Proxy(application, {
      get(target, property) {
        const source: object = SCOPE_METHODS.has(property) ? scope : target
        const member: unknown = Reflect.get(source, property, source)
        if (typeof member !== 'function') return member
        if (!PROCESS_WIDE_METHODS.has(property)) return member.bind(source)
        return (...args: unknown[]) => {
          warnProcessWide(`app().${String(property)}()`, 'app().instance() binds for this request')
          return (member as (...args: unknown[]) => unknown).apply(source, args)
        }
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

/**
 * Laravel's report(): hands an error to the exception handler, which logs it unless its `dontReport` list skips it,
 * and lets the request carry on. Without a handler, it goes to the console.
 */
export async function report(error: unknown): Promise<void> {
  const container = currentContainer()
  if (container !== undefined && container.bound(ExceptionHandler)) await container.make(ExceptionHandler).report(error)
  else console.error(error)
}

/**
 * Laravel's rescue(): runs the callback and returns its value; if it throws, reports the error (unless `report` is
 * false, or a function of the error that returns false) and returns the fallback, or what the fallback function
 * returns for the error.
 */
export async function rescue<T, R = undefined>(
  callback: () => T | Promise<T>,
  rescue?: R | ((error: unknown) => R | Promise<R>),
  shouldReport: boolean | ((error: unknown) => boolean) = true,
): Promise<T | R> {
  try {
    return await callback()
  } catch (error) {
    if (typeof shouldReport === 'function' ? shouldReport(error) : shouldReport) await report(error)
    return typeof rescue === 'function' ? await (rescue as (error: unknown) => R | Promise<R>)(error) : (rescue as R)
  }
}
