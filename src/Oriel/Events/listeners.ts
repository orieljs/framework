import type { Class } from '@orieljs/contracts'

/** A [ListenerClass, methodName] pair, e.g. [Subscriber, 'onUserRegistered']. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- E documents the event type the method handles
export type ListenerTuple<E> = [Class<object>, string]

export function isListenerTuple(value: unknown): value is ListenerTuple<unknown> {
  return Array.isArray(value) && value.length === 2 && typeof value[0] === 'function' && typeof value[1] === 'string'
}

/** A class with a handle() method on its prototype, as opposed to a plain closure listener. */
export function isListenerClass(value: unknown): value is Class<{ handle(...args: unknown[]): unknown }> {
  return typeof value === 'function' && typeof (value.prototype as { handle?: unknown } | undefined)?.handle === 'function'
}
