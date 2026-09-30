import { Application, HttpRequest, InertiaFactory } from '@orieljs/contracts'
import { ContainerNotAvailableError, currentContainer } from '@orieljs/container'
import type { Response } from './Response'
import { ResponseFactory } from './ResponseFactory'

type Obj = Record<string, unknown>

/**
 * The factory for the current context: the request's own (scoped) factory inside a request, else the
 * application's root factory (a service provider sharing props for every request).
 */
export function inertiaFactory(): ResponseFactory {
  const container = currentContainer()
  if (container === undefined) throw new ContainerNotAvailableError('Inertia')
  if (container.bound(HttpRequest)) return container.make(InertiaFactory) as ResponseFactory
  return container.make(Application).make(ResponseFactory)
}

/** inertia('Posts/Index', { posts }) → an Inertia response; inertia() → the factory. */
export function inertia(): ResponseFactory
export function inertia<C extends string, P extends Obj = Record<never, never>>(component: C, props?: P): Response<C, P>
export function inertia(component?: string, props: Obj = {}): ResponseFactory | Response {
  const factory = inertiaFactory()
  return component === undefined ? factory : factory.render(component, props)
}

/**
 * The Inertia facade: Inertia.render(), Inertia.share(), Inertia.defer(), Inertia.flash(...).back(), …
 * Resolved on every access, so it always talks to the current request's factory.
 */
export const Inertia: ResponseFactory = new Proxy({} as ResponseFactory, {
  get(_target, property) {
    if (typeof property === 'symbol' || property === 'then') return undefined
    const factory = inertiaFactory()
    const value = Reflect.get(factory, property, factory) as unknown
    return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(factory) : value
  },
})
