import type { Abstract } from '@orieljs/contracts'
import { ContainerNotAvailableError, currentContainer, describe } from '@orieljs/container'

export interface FacadeStatics<T> {
  getFacadeRoot(): T
  /** Replace the instance in the current container (used by X.fake()). */
  swap(instance: T): void
}
export type Facade<T, X = object> = T & X & FacadeStatics<T>

export function facade<T extends object, X extends object = object>(abstract: Abstract<T>, extras?: X): Facade<T, X> {
  const container = () => {
    const c = currentContainer()
    if (!c) throw new ContainerNotAvailableError(describe(abstract))
    return c
  }
  const statics: FacadeStatics<T> = {
    getFacadeRoot: () => container().make(abstract),
    swap: (instance) => void container().instance(abstract, instance),
  }

  const proxy: Facade<T, X> = new Proxy({} as Facade<T, X>, {
    get(_target, prop) {
      if (typeof prop === 'symbol' || prop === 'then') return undefined
      if (extras && Object.hasOwn(extras, prop)) {
        const extra = (extras as Record<string, unknown>)[prop]
        return typeof extra === 'function' ? extra.bind(proxy) : extra
      }
      if (Object.hasOwn(statics, prop)) return statics[prop as keyof FacadeStatics<T>]
      const root = statics.getFacadeRoot()
      const value = Reflect.get(root, prop, root)
      return typeof value === 'function' ? value.bind(root) : value
    },
  })
  return proxy
}
