import { randomUUID } from 'node:crypto'
import type { Class, ClassRegistry, Job, QueuePayload } from '@orieljs/contracts'
import { JobSerializationError } from './errors'
import { classNameOf, resolveClass, restoreInstance, serializeFields, type Encoded } from './serialization'
import { BATCH_CALLBACK, CHAIN, symbolValue, UNIQUE_LOCK, type ChainSpec, type UniqueLockSpec } from './symbols'

/**
 * The payload Oriel stores: the QueuePayload contract (which carries retryUntil and failOnTimeout) plus the
 * missing-model flag and the chain / unique-lock bookkeeping. `data` holds the job's encoded own fields.
 */
export interface QueueJobPayload extends QueuePayload {
  data: Record<string, Encoded>
  deleteWhenMissingModels?: boolean
  chain?: QueueJobPayload[]
  chainConnection?: string
  chainQueue?: string
  chainCatch?: QueueJobPayload[]
  uniqueLock?: UniqueLockSpec
  /** A batch's then/catch/finally callback: it carries the batchId but isn't one of the batch's jobs. */
  batchCallback?: boolean
}

/** The job members the queue reads (all optional; see the ShouldQueue contract). */
interface JobOptions {
  tries?: unknown
  backoff?: unknown
  timeout?: unknown
  failOnTimeout?: unknown
  deleteWhenMissingModels?: unknown
  batchId?: unknown
  retryUntil?: unknown
  displayName?: unknown
}

export function normalizeBackoff(backoff: unknown): number[] | undefined {
  if (typeof backoff === 'number') return [backoff]
  if (typeof backoff === 'string' && backoff !== '') return backoff.split(',').map((part) => Number(part.trim()))
  if (Array.isArray(backoff)) return backoff.map(Number)
  return undefined
}

function toUnixMs(value: unknown): number | undefined {
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number') return value
  return undefined
}

/** `value` if it's a string, else `undefined`. Internal; later Queue/Bus tasks import this to read string options. */
export function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

const call = (target: object, value: unknown): unknown => (typeof value === 'function' ? (value as () => unknown).call(target) : value)

/** Builds the payload for a job instance. Registers the job's class (and nested classes) in the ClassRegistry. */
export function createPayload(job: Job, registry: ClassRegistry): QueueJobPayload {
  const cls = job.constructor as Class<unknown> | undefined
  if (typeof job !== 'object' || job === null || cls === undefined || cls === Object) {
    throw new JobSerializationError('Only class instances with a handle() method can be queued, not plain objects.')
  }
  const name = classNameOf(registry, cls)
  const options = job as JobOptions
  const displayName = call(job, options.displayName)

  const payload: QueueJobPayload = {
    uuid: randomUUID(),
    job: name,
    displayName: optionalString(displayName) || name,
    data: serializeFields(job, registry, name),
    attempts: 0,
    pushedAt: Date.now(),
  }
  const tries = call(job, options.tries)
  if (typeof tries === 'number') payload.maxTries = tries
  const backoff = normalizeBackoff(call(job, options.backoff))
  if (backoff) payload.backoff = backoff
  if (typeof options.timeout === 'number') payload.timeout = options.timeout
  const retryUntil = typeof options.retryUntil === 'function' ? toUnixMs(call(job, options.retryUntil)) : undefined
  if (retryUntil !== undefined) payload.retryUntil = retryUntil
  if (options.failOnTimeout === true) payload.failOnTimeout = true
  if (options.deleteWhenMissingModels === true || (cls as unknown as JobOptions).deleteWhenMissingModels === true) {
    payload.deleteWhenMissingModels = true
  }
  const batchId = optionalString(options.batchId)
  if (batchId !== undefined) payload.batchId = batchId
  if (symbolValue<boolean>(job, BATCH_CALLBACK) === true) payload.batchCallback = true

  const chain = symbolValue<ChainSpec>(job, CHAIN)
  if (chain && chain.jobs.length > 0) payload.chain = chain.jobs.map((next) => createPayload(next, registry))
  if (chain?.connection !== undefined) payload.chainConnection = chain.connection
  if (chain?.queue !== undefined) payload.chainQueue = chain.queue
  if (chain && chain.catch.length > 0) payload.chainCatch = chain.catch.map((callback) => createPayload(callback, registry))

  const uniqueLock = symbolValue<UniqueLockSpec>(job, UNIQUE_LOCK)
  if (uniqueLock) payload.uniqueLock = uniqueLock
  return payload
}

/** Restores the job instance from a payload, without calling its constructor. Models are re-fetched. */
export async function restoreJob<T extends Job = Job>(payload: QueuePayload, registry: ClassRegistry): Promise<T> {
  const cls = resolveClass(registry, payload.job)
  return restoreInstance<T>(cls.prototype as object, payload.data as Record<string, Encoded>, registry)
}

/** JSON with `attempts` as the first key, so the redis Lua scripts can bump it without re-encoding the payload. */
export function encodePayload(payload: QueuePayload): string {
  const { attempts, ...rest } = payload
  return JSON.stringify({ attempts, ...rest })
}

export function decodePayload(raw: string): QueueJobPayload {
  let decoded: unknown
  try {
    decoded = JSON.parse(raw)
  } catch {
    throw new JobSerializationError('Invalid queue payload: not JSON.')
  }
  const payload = decoded as Partial<QueueJobPayload> | null
  if (!payload || typeof payload.job !== 'string' || typeof payload.uuid !== 'string') {
    throw new JobSerializationError('Invalid queue payload: missing "job" or "uuid".')
  }
  return { ...payload, attempts: Number(payload.attempts ?? 0), data: payload.data ?? {} } as QueueJobPayload
}
