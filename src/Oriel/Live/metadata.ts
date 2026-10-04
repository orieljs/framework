/**
 * TC39 decorators for Live components (@On, @Locked, @Computed) and the readers that merge them with the static
 * fallbacks (`static listeners`, `static locked`, `static computed`).
 *
 * Neither Node 24 nor Bun defines Symbol.metadata, and compilers only attach decorator metadata when it exists, so it
 * is installed (as the registered symbol, which TypeScript, esbuild and Bun agree on) before any component loads.
 */
;(Symbol as { metadata?: symbol }).metadata ??= Symbol.for('Symbol.metadata')

const LISTENERS = Symbol.for('oriel:live.listeners')
const LOCKED = Symbol.for('oriel:live.locked')
const COMPUTED = Symbol.for('oriel:live.computed')

type Metadata = Record<PropertyKey, unknown>

/**
 * The subclass's metadata object inherits from its parent's through the prototype chain, so a list read from it may
 * be the parent's: copy it onto the subclass before adding to it.
 */
function own<T>(metadata: Metadata, key: symbol, empty: () => T, copy: (inherited: T) => T): T {
  if (!Object.hasOwn(metadata, key)) metadata[key] = metadata[key] === undefined ? empty() : copy(metadata[key] as T)
  return metadata[key] as T
}

/** @On('post-created'): calls the method when the event is dispatched (by this or any component, or the browser). */
export function On(event: string) {
  return function (_method: unknown, context: ClassMethodDecoratorContext): void {
    const listeners = own<Record<string, string[]>>(context.metadata as Metadata, LISTENERS, () => ({}), (inherited) =>
      Object.fromEntries(Object.entries(inherited).map(([name, methods]) => [name, [...methods]])),
    )
    // An override decorated like the method it replaces is still one listener.
    const methods = (listeners[event] ??= [])
    if (!methods.includes(String(context.name))) methods.push(String(context.name))
  }
}

/** @Locked: a property the browser can't change, or a method the browser can't call. */
export function Locked(_target: unknown, context: ClassFieldDecoratorContext | ClassMethodDecoratorContext): void {
  own<string[]>(context.metadata as Metadata, LOCKED, () => [], (inherited) => [...inherited]).push(String(context.name))
}

/** Per-instance caches of @Computed getters. A component instance lives for one request, so this is per request. */
const computedCache = new WeakMap<object, Map<string, unknown>>()

/** Runs the getter once per instance (one request) and returns the cached value afterwards. */
export function cachedGetter<T>(name: string, getter: (this: object) => T): (this: object) => T {
  return function (this: object): T {
    let cache = computedCache.get(this)
    if (cache === undefined) computedCache.set(this, (cache = new Map()))
    if (!cache.has(name)) cache.set(name, getter.call(this))
    return cache.get(name) as T
  }
}

/** @Computed: a getter cached for the rest of the request, never part of the component's state. */
export function Computed<T>(getter: (this: object) => T, context: ClassGetterDecoratorContext): (this: object) => T {
  own<string[]>(context.metadata as Metadata, COMPUTED, () => [], (inherited) => [...inherited]).push(String(context.name))
  return cachedGetter(String(context.name), getter)
}

/** Drops the cached @Computed values of one instance (after `reset()`, for example). */
export function forgetComputed(instance: object): void {
  computedCache.delete(instance)
}

interface Statics {
  listeners?: Record<string, string>
  locked?: string[]
  computed?: string[]
  [key: symbol]: unknown
}

function metadataOf(cls: Statics): Metadata {
  return (cls[(Symbol as unknown as { metadata: symbol }).metadata] as Metadata | undefined) ?? {}
}

/**
 * The classes from the root of the chain down to `cls`. Static properties shadow along the chain instead of merging, so
 * each level's own statics are read separately and added to its parent's.
 */
function chainOf(cls: object): Statics[] {
  const chain: Statics[] = []
  for (let c: object | null = cls; c !== null && c !== Function.prototype; c = Object.getPrototypeOf(c) as object | null) {
    chain.unshift(c as Statics)
  }
  return chain
}

/** The values of the own static `key` of every class in the chain, parents first. */
function staticsOf<K extends 'listeners' | 'locked' | 'computed'>(cls: object, key: K): NonNullable<Statics[K]>[] {
  return chainOf(cls).flatMap((c) => (Object.hasOwn(c, key) && c[key] !== undefined ? [c[key] as NonNullable<Statics[K]>] : []))
}

/** Event name → method names, from @On and `static listeners` (of the class and its parents). */
export function listenersOf(cls: object): Record<string, string[]> {
  const result: Record<string, string[]> = {}
  for (const [event, methods] of Object.entries((metadataOf(cls as Statics)[LISTENERS] as Record<string, string[]> | undefined) ?? {})) {
    result[event] = [...methods]
  }
  for (const listeners of staticsOf(cls, 'listeners')) {
    for (const [event, method] of Object.entries(listeners)) {
      const methods = (result[event] ??= [])
      if (!methods.includes(method)) methods.push(method)
    }
  }
  return result
}

/** Locked property and method names, from @Locked and `static locked` (of the class and its parents). */
export function lockedOf(cls: object): Set<string> {
  return new Set([...((metadataOf(cls as Statics)[LOCKED] as string[] | undefined) ?? []), ...staticsOf(cls, 'locked').flat()])
}

/** Computed getter names, from @Computed and `static computed` (of the class and its parents). */
export function computedOf(cls: object): Set<string> {
  return new Set([...((metadataOf(cls as Statics)[COMPUTED] as string[] | undefined) ?? []), ...staticsOf(cls, 'computed').flat()])
}
