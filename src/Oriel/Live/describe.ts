import { currentContainer } from '@orieljs/container'
import { Component } from './Component'
import { isCallable, isUpdatable } from './security'

/**
 * What the browser may do with a component class, for editors (`oriel ide:info`): the actions it may call and the
 * properties it may set, each sorted. The instance is built as mounting builds one, and none of its hooks run.
 */
export function describeComponent(cls: new () => Component): { actions: string[]; properties: string[] } {
  const container = currentContainer()
  const instance = container ? container.make(cls) : new cls()
  const methods = new Set<string>()
  const isBase = (proto: object) => proto === Component.prototype || proto === Object.prototype
  for (let proto = Object.getPrototypeOf(instance) as object | null; proto !== null && !isBase(proto); proto = Object.getPrototypeOf(proto) as object | null) {
    for (const name of Object.getOwnPropertyNames(proto)) methods.add(name)
  }
  return {
    actions: [...methods].filter((name) => isCallable(instance, name)).sort(),
    properties: Object.keys(instance).filter((name) => isUpdatable(instance, name)).sort(),
  }
}
