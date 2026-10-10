import type { Job } from '@orieljs/contracts'

/**
 * Symbol.for keys shared with @orieljs/queue (which declares the same keys; the two packages never import each other).
 * Symbol-keyed properties are never serialized into a payload's data.
 */

/** "Queue me" marker, set on the Queueable prototype. */
export const SHOULD_QUEUE = Symbol.for('oriel:bus.shouldQueue')
/** The running QueueJob, set on the restored job by Queue's CallQueuedHandler. */
export const QUEUE_JOB = Symbol.for('oriel:queue.job')
/** The chain spec set on a chain's first job; Queue turns it into payload.chain & co. */
export const CHAIN = Symbol.for('oriel:queue.chain')
/** The unique-lock spec set after acquiring the lock; Queue copies it to payload.uniqueLock and releases it. */
export const UNIQUE_LOCK = Symbol.for('oriel:queue.uniqueLock')

export interface ChainSpec {
  jobs: Job[]
  connection?: string
  queue?: string
  catch: Job[]
}

export interface UniqueLockSpec {
  key: string
  store?: string
  untilProcessing: boolean
}

const QUEUE_OPTIONS = ['connection', 'queue', 'delay', 'tries', 'backoff', 'timeout'] as const

type Members = Record<PropertyKey, unknown>

/**
 * Whether dispatch() queues the job: it carries ShouldQueue's `shouldQueue: true` (a `readonly shouldQueue = true`
 * field, or the Queueable base class's getter), the SHOULD_QUEUE symbol, a value for any ShouldQueue option, or
 * defines uniqueId()/retryUntil().
 */
export function isQueueable(job: unknown): boolean {
  if (typeof job !== 'object' || job === null) return false
  const members = job as Members
  if (members.shouldQueue === true || members[SHOULD_QUEUE] === true) return true
  if (QUEUE_OPTIONS.some((option) => members[option] !== undefined)) return true
  return typeof members.uniqueId === 'function' || typeof members.retryUntil === 'function'
}

/** Laravel's ShouldBeUnique: the job defines uniqueId(), uniqueFor, uniqueUntilProcessing or uniqueVia(). */
export function isUnique(job: unknown): boolean {
  if (typeof job !== 'object' || job === null) return false
  const members = job as Members
  return (
    typeof members.uniqueId === 'function' ||
    members.uniqueFor !== undefined ||
    members.uniqueUntilProcessing === true ||
    typeof members.uniqueVia === 'function'
  )
}

export function setSymbol(target: object, key: symbol, value: unknown): void {
  ;(target as Members)[key] = value
}

export function getSymbol<T>(target: object, key: symbol): T | undefined {
  return (target as Members)[key] as T | undefined
}

/** `value` if it's a string, else `undefined`. Internal helper; not exported from Bus's index.ts. */
export function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}
