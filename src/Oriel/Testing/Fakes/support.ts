import type { Class, Token } from '@orieljs/contracts'
import { currentContainer } from '@orieljs/container'
import { facade } from '@orieljs/support'
import { equals } from '../assert'

/** What an assertion targets: a class (exact constructor), or a name (a string event, a class name or a registry name). */
export type Target<T = unknown> = Class<T> | string

/** A count, or a filter over the recorded items. */
export type CountOrFilter<A extends unknown[]> = number | ((...args: A) => boolean)

/** Swaps the fake in through the facade machinery (`facade(token).swap(fake)`: an instance on the current container). */
export function install<T extends object, F extends T>(token: Token<T>, fake: F): F {
  facade(token).swap(fake)
  return fake
}

/** The instance currently bound for `token`, if any (the thing a fake wraps). */
export function bound<T>(token: Token<T>): T | undefined {
  const container = currentContainer()
  return container !== undefined && container.bound(token) ? container.make(token) : undefined
}

export function nameOf(target: Target | object): string {
  if (typeof target === 'string') return target
  if (typeof target === 'function') return target.name
  return (target as object).constructor.name
}

/** A recorded object (or string event) matches a target: same constructor, or the same (class) name. */
export function matches(item: unknown, target: Target): boolean {
  if (typeof target === 'string') return typeof item === 'string' ? item === target : typeof item === 'object' && item !== null && item.constructor.name === target
  return typeof item === 'object' && item !== null && item.constructor === target
}

export function matchesAny(item: unknown, targets: Target[]): boolean {
  return targets.some((target) => matches(item, target))
}

/** A class or instance in an expected list: classes match by constructor, instances by constructor and equal fields. */
export function sameJob(actual: object, expected: Target | object): boolean {
  if (typeof expected === 'function' || typeof expected === 'string') return matches(actual, expected as Target)
  return actual.constructor === expected.constructor && equals({ ...actual }, { ...expected })
}

/** Bus's ShouldQueue marker (the Queueable base class sets it on its prototype); the same Symbol.for key as Bus's. */
export const SHOULD_QUEUE = Symbol.for('oriel:bus.shouldQueue')
const QUEUE_OPTIONS = ['connection', 'queue', 'delay', 'tries', 'backoff', 'timeout'] as const

type Members = Record<PropertyKey, unknown>

/**
 * A copy of Bus's isQueueable(), read on the instance: ShouldQueue's `shouldQueue: true` (own field or prototype),
 * the SHOULD_QUEUE symbol, a value for any ShouldQueue option, or uniqueId()/retryUntil().
 */
export function isQueueable(job: unknown): boolean {
  if (typeof job !== 'object' || job === null) return false
  const members = job as Members
  if (members.shouldQueue === true || members[SHOULD_QUEUE] === true) return true
  if (QUEUE_OPTIONS.some((option) => members[option] !== undefined)) return true
  return typeof members.uniqueId === 'function' || typeof members.retryUntil === 'function'
}
