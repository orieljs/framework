import type { Class } from '@orieljs/contracts'

/** The same Symbol.for key Bus's real `Queueable` mixin sets on job prototypes (the Queue/Bus protocol). */
const SHOULD_QUEUE = Symbol.for('oriel:bus.shouldQueue')

const QUEUE_OPTION_KEYS = ['connection', 'queue', 'delay', 'tries', 'backoff', 'timeout'] as const
/** Copied onto the queued job too, without making a listener queued on their own. */
const COPIED_OPTION_KEYS = [...QUEUE_OPTION_KEYS, 'afterCommit'] as const
type CopiedOptionKey = (typeof COPIED_OPTION_KEYS)[number]

/**
 * Whether a listener opts into queueing, like the Queue/Bus protocol's own `isQueueable(job)`: ShouldQueue's
 * `shouldQueue: true`, the SHOULD_QUEUE symbol, an option, or a `uniqueId`/`retryUntil` method. Unlike a job (already
 * an instance by the time Bus sees it), a listener is a *class* registered with `listen()`, so Events must build it
 * first — `this.container.make(cls)` is cheap and side-effect-free for listener classes, which have DI-only
 * constructors — and then applies the protocol rule to that instance: the marker (readable off the instance through
 * the prototype chain), an **instance** option field with a defined value, or an instance `uniqueId`/`retryUntil`
 * method — the same fields Mail's and Notifications' `isQueueableMailable`/equivalent read. A **static** field or
 * method on the class (`shouldQueue`, an option, `uniqueId`/`retryUntil`) counts too, as an extra on top of the
 * protocol rule (not instead of it), so an existing `static queue = '...'` listener still works.
 */
export function isQueueableListener(cls: Class<unknown>, instance: object): boolean {
  const members = instance as Record<PropertyKey, unknown>
  const statics = cls as unknown as Record<string, unknown>
  if (members.shouldQueue === true || statics.shouldQueue === true || members[SHOULD_QUEUE] === true) return true
  if (QUEUE_OPTION_KEYS.some((key) => members[key] !== undefined || statics[key] !== undefined)) return true
  // A `uniqueId` method also makes the queued job unique (uniqueSpecOf); `retryUntil` is forwarded by
  // CallQueuedListener.retryUntil().
  return (
    typeof members.uniqueId === 'function' ||
    typeof members.retryUntil === 'function' ||
    typeof statics.uniqueId === 'function' ||
    typeof statics.retryUntil === 'function'
  )
}

const isString = (value: unknown): value is string => typeof value === 'string'
const isNumber = (value: unknown): value is number => typeof value === 'number'
const isNumberOrNumberArray = (value: unknown): value is number | number[] =>
  isNumber(value) || (Array.isArray(value) && value.every(isNumber))

/** Each option key's expected shape, so a method's return value (or a mistyped field) never reaches the job untyped. */
const VALIDATORS: Record<CopiedOptionKey, (value: unknown) => boolean> = {
  connection: isString,
  queue: isString,
  delay: isNumber,
  tries: isNumber,
  timeout: isNumber,
  backoff: isNumberOrNumberArray,
  afterCommit: (value) => typeof value === 'boolean',
}

/**
 * Copies the instance's (falling back to the class's static) ShouldQueue options onto the wrapper job. Laravel lets
 * these be methods (`backoff() { return [1, 5] }`) as well as plain fields — a method value is called (on the
 * instance, or on the class for a static) before use, never copied as-is, since Bus's serializer rejects functions.
 * Anything that isn't the expected type for its key (after resolving a method) is dropped rather than forwarded.
 */
export function queueOptionsOf(cls: Class<unknown>, instance: object): Partial<Record<CopiedOptionKey, unknown>> {
  const statics = cls as unknown as Record<string, unknown>
  const members = instance as Record<string, unknown>
  const options: Partial<Record<CopiedOptionKey, unknown>> = {}
  for (const key of COPIED_OPTION_KEYS) {
    let value: unknown
    let onInstance = true
    if (members[key] !== undefined) value = members[key]
    else if (statics[key] !== undefined) {
      value = statics[key]
      onInstance = false
    } else continue
    if (typeof value === 'function') value = onInstance ? value.call(instance) : value.call(cls)
    if (VALIDATORS[key](value)) options[key] = value
  }
  return options
}

/** Bus's UNIQUE key, the same `Symbol.for` (Events can't import Bus): the spec a CallQueuedListener carries. */
export const UNIQUE: unique symbol = Symbol.for('oriel:bus.unique')

/** Bus's UniqueSpec, declared again here: the lock is `oriel_unique_job:<name>:<id>`. */
export interface UniqueSpec {
  name: string
  id: string
  for?: number
  untilProcessing?: boolean
  via?: string
}

/**
 * Laravel 13's unique queued listeners (Laravel 12 has none): the listener's uniqueId(...data), uniqueFor,
 * uniqueUntilProcessing and uniqueVia(...data), read off the instance and else the class, as queueOptionsOf does,
 * and resolved now, at dispatch. `name` is the listener's registered name, which CallQueuedListener.displayName()
 * shows. undefined when the listener declares none of them.
 */
export function uniqueSpecOf(cls: Class<unknown>, instance: object, name: string, data: unknown[]): UniqueSpec | undefined {
  const statics = cls as unknown as Record<string, unknown>
  const members = instance as Record<string, unknown>
  const read = (key: string): { value: unknown; on: unknown } | undefined => {
    if (members[key] !== undefined) return { value: members[key], on: instance }
    if (statics[key] !== undefined) return { value: statics[key], on: cls }
    return undefined
  }
  const resolve = (key: string): unknown => {
    const found = read(key)
    if (found === undefined) return undefined
    return typeof found.value === 'function' ? (found.value as (...args: unknown[]) => unknown).apply(found.on, data) : found.value
  }
  const declared =
    typeof read('uniqueId')?.value === 'function' ||
    read('uniqueFor') !== undefined ||
    read('uniqueUntilProcessing')?.value === true ||
    typeof read('uniqueVia')?.value === 'function'
  if (!declared) return undefined
  const id = typeof read('uniqueId')?.value === 'function' ? resolve('uniqueId') : undefined
  const spec: UniqueSpec = { name, id: id === undefined || id === null ? '' : String(id) }
  const uniqueFor = resolve('uniqueFor')
  if (typeof uniqueFor === 'number') spec.for = uniqueFor
  if (read('uniqueUntilProcessing')?.value === true) spec.untilProcessing = true
  const via = typeof read('uniqueVia')?.value === 'function' ? resolve('uniqueVia') : undefined
  if (typeof via === 'string') spec.via = via
  return spec
}
