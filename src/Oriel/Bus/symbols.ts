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
/**
 * The uniqueness of the class a wrapper job runs (a queued mailable, notification or listener), set on the wrapper by
 * Mail, Notifications and Events, which can't import Bus. isUnique() and UniqueLock read it instead of the job's own
 * members; being symbol-keyed it never reaches the payload (the lock itself travels as payload.uniqueLock).
 */
export const UNIQUE = Symbol.for('oriel:bus.unique')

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

/** What a wrapper carries under UNIQUE: the lock is `oriel_unique_job:<name>:<id>`. */
export interface UniqueSpec {
  /** The wrapped class, as the job's displayName(): `OrderShipped`, not `SendQueuedMailable`. */
  name: string
  /** The wrapped object's uniqueId(), '' when it has none (one at a time per class, as Laravel). */
  id: string
  /** uniqueFor in seconds; 0 or none means the lock lasts until the job is done. */
  for?: number
  /** uniqueUntilProcessing: the lock goes when the job starts rather than when it is done. */
  untilProcessing?: boolean
  /** uniqueVia(): the cache store holding the lock. */
  via?: string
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

/**
 * Laravel's ShouldBeUnique: the job defines uniqueId(), uniqueFor, uniqueUntilProcessing or uniqueVia(), or carries
 * the UNIQUE spec of the class it wraps.
 */
export function isUnique(job: unknown): boolean {
  if (typeof job !== 'object' || job === null) return false
  const members = job as Members
  if (members[UNIQUE] !== undefined) return true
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

/** Seconds from a delay given as seconds or a Date (here rather than in Dispatcher.ts, so PendingBatch needs no cycle). */
export function delaySeconds(delay: unknown): number {
  if (delay instanceof Date) return Math.max(0, (delay.getTime() - Date.now()) / 1000)
  return typeof delay === 'number' && delay > 0 ? delay : 0
}

/** `value` if it's a string, else `undefined`. Internal helper; not exported from Bus's index.ts. */
export function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}
