import { Collection } from '@orieljs/collections'
import { Component } from './Component'
import { computedOf, lockedOf } from './metadata'
import { isModel } from './synthesizers'

/** Lifecycle hooks and the render method: never actions (Livewire's protected method list). */
const HOOKS = new Set(['constructor', 'render', 'placeholder', 'mount', 'boot', 'booted', 'hydrate', 'dehydrate', 'updating', 'updated', 'rendering', 'rendered', 'exception'])
const HOOK_PREFIX = /^(updating|updated|hydrate|dehydrate)[A-Z_]/
/** Path segments that could reach a prototype. */
const UNSAFE_SEGMENTS = new Set(['__proto__', 'prototype', 'constructor'])

/**
 * Component's own API (dispatch, validate, reset, $action, __invoke, …), read from its prototype once, on first use:
 * Component.ts imports this module, so Component may not be initialized yet while this one loads.
 */
let baseApi: Set<string> | undefined
const isBaseApi = (name: string) => (baseApi ??= new Set(Object.getOwnPropertyNames(Component.prototype))).has(name)
/** A canonical array index: '0', '12'; not '01', '-1', '1.5' or 'length'. */
const INDEX = /^(?:0|[1-9]\d*)$/

/**
 * Whether the browser may address `segment` of `array`: an existing item or the next one (an append). Anything else
 * would add a named property to the array or leave holes in it (a huge index makes it billions of items long).
 */
export function isArraySlot(array: readonly unknown[], segment: string): boolean {
  return INDEX.test(segment) && Number(segment) <= array.length
}

/**
 * Whether the browser may call `method`: a public method declared on the user's classes below Component, not a hook,
 * not `_private`, not `$magic` (those are handled separately), not a getter and not @Locked.
 */
export function isCallable(instance: Component, method: string): boolean {
  if (method === '' || method.startsWith('_') || method.startsWith('$') || method.startsWith('#')) return false
  if (HOOKS.has(method) || HOOK_PREFIX.test(method) || isBaseApi(method)) return false
  if (lockedOf(instance.constructor).has(method)) return false
  // Stops at Component.prototype, or at Object.prototype for a component built on another copy of Component.
  const isBase = (proto: object) => proto === Component.prototype || proto === Object.prototype
  for (let proto = Object.getPrototypeOf(instance) as object | null; proto !== null && !isBase(proto); proto = Object.getPrototypeOf(proto) as object | null) {
    const descriptor = Object.getOwnPropertyDescriptor(proto, method)
    if (descriptor !== undefined) return typeof descriptor.value === 'function'
  }
  return false
}

/**
 * Whether the browser may set `path` ('title', 'items.0.name'): the root must be an existing public field that is not
 * `_private`, @Locked or computed; models and collections can't be changed, wherever they sit in the path (nor their
 * attributes); an array is only reached by the index of an existing item or the next one; no prototype keys.
 */
export function isUpdatable(instance: Component, path: string): boolean {
  const segments = path.split('.')
  const root = segments[0]!
  if (root === '' || root.startsWith('_') || segments.some((segment) => segment === '' || UNSAFE_SEGMENTS.has(segment))) return false
  if (!Object.hasOwn(instance, root)) return false
  const descriptor = Object.getOwnPropertyDescriptor(instance, root)!
  if (!descriptor.enumerable || descriptor.get !== undefined) return false
  const cls = instance.constructor
  if (lockedOf(cls).has(root) || computedOf(cls).has(root)) return false
  // Walk the existing value along the path: a model or collection anywhere on the way (the root, an array item, an
  // object member, the final value) is read-only, so its attributes can't be set through a dotted path either.
  let node = descriptor.value as unknown
  for (const segment of segments.slice(1)) {
    if (isModel(node) || node instanceof Collection) return false
    if (Array.isArray(node) && !isArraySlot(node, segment)) return false
    if (typeof node !== 'object' || node === null || !Object.hasOwn(node, segment)) return true
    node = (node as Record<string, unknown>)[segment]
  }
  return !isModel(node) && !(node instanceof Collection)
}
