import type { Job } from '@orieljs/contracts'

/**
 * Symbol.for keys shared with @orieljs/bus (which declares the same keys; the two packages never import each other).
 * Symbol-keyed properties are never serialized into a payload's data.
 */

/** The running QueueJob, set on the restored job instance by CallQueuedHandler. */
export const QUEUE_JOB = Symbol.for('oriel:queue.job')
/** A ChainSpec, set on the first job of a chain by Bus. createPayload() turns it into payload.chain & co. */
export const CHAIN = Symbol.for('oriel:queue.chain')
/** A UniqueLockSpec, set by Bus after acquiring a unique-job lock. createPayload() copies it to payload.uniqueLock. */
export const UNIQUE_LOCK = Symbol.for('oriel:queue.uniqueLock')
/** Set on a batch's then/catch/finally callback job when it's dispatched. createPayload() turns it into
 *  payload.batchCallback, so the callback keeps its batchId without being counted as one of the batch's jobs. */
export const BATCH_CALLBACK = Symbol.for('oriel:queue.batchCallback')

export interface ChainSpec {
  jobs: Job[]
  connection?: string
  queue?: string
  catch: Job[]
}

export interface UniqueLockSpec {
  key: string
  /** Cache store name (undefined = the default store). */
  store?: string
  untilProcessing: boolean
}

/** Sets a symbol-keyed property on any object. */
export function setSymbolValue(target: object, key: symbol, value: unknown): void {
  ;(target as Record<symbol, unknown>)[key] = value
}

/** Reads a symbol-keyed property from any object. */
export function symbolValue<T>(target: object, key: symbol): T | undefined {
  return (target as Record<symbol, unknown>)[key] as T | undefined
}
