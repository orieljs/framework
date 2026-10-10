import type { Class } from '@orieljs/contracts'

/** The same Symbol.for key Bus's real `Queueable` mixin sets on job prototypes (the Queue/Bus protocol). */
const SHOULD_QUEUE = Symbol.for('oriel:bus.shouldQueue')

const QUEUE_OPTION_KEYS = ['connection', 'queue', 'delay', 'tries', 'backoff', 'timeout'] as const
type QueueOptionKey = (typeof QUEUE_OPTION_KEYS)[number]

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
  // Laravel doesn't support ShouldBeUnique on listeners: a `uniqueId`/`retryUntil` method only marks the listener as
  // queued here — it is never forwarded to the wrapper job (see queueOptionsOf and CallQueuedListener.retryUntil).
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
const VALIDATORS: Record<QueueOptionKey, (value: unknown) => boolean> = {
  connection: isString,
  queue: isString,
  delay: isNumber,
  tries: isNumber,
  timeout: isNumber,
  backoff: isNumberOrNumberArray,
}

/**
 * Copies the instance's (falling back to the class's static) ShouldQueue options onto the wrapper job. Laravel lets
 * these be methods (`backoff() { return [1, 5] }`) as well as plain fields — a method value is called (on the
 * instance, or on the class for a static) before use, never copied as-is, since Bus's serializer rejects functions.
 * Anything that isn't the expected type for its key (after resolving a method) is dropped rather than forwarded.
 */
export function queueOptionsOf(cls: Class<unknown>, instance: object): Partial<Record<QueueOptionKey, unknown>> {
  const statics = cls as unknown as Record<string, unknown>
  const members = instance as Record<string, unknown>
  const options: Partial<Record<QueueOptionKey, unknown>> = {}
  for (const key of QUEUE_OPTION_KEYS) {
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
