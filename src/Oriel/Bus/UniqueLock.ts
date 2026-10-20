import type { CacheManager, CacheRepository, Job } from '@orieljs/contracts'
import { getSymbol, UNIQUE, type UniqueLockSpec, type UniqueSpec } from './symbols'

interface UniqueMembers {
  uniqueId?: () => unknown
  uniqueFor?: number | (() => number)
  uniqueUntilProcessing?: boolean
  uniqueVia?: () => string | undefined
}

/** The job's uniqueness: the UNIQUE spec of the class it wraps, else its own members (Laravel's). */
function uniquenessOf(job: Job): UniqueSpec {
  const wrapped = getSymbol<UniqueSpec>(job, UNIQUE)
  if (wrapped !== undefined) return wrapped
  const members = job as UniqueMembers
  const uniqueId = members.uniqueId?.call(job)
  const spec: UniqueSpec = { name: job.constructor.name, id: uniqueId === undefined || uniqueId === null ? '' : String(uniqueId) }
  const uniqueFor = typeof members.uniqueFor === 'function' ? members.uniqueFor.call(job) : members.uniqueFor
  if (uniqueFor !== undefined) spec.for = uniqueFor
  if (members.uniqueUntilProcessing === true) spec.untilProcessing = true
  const via = members.uniqueVia?.call(job)
  if (via !== undefined) spec.via = via
  return spec
}

/**
 * Laravel's UniqueLock. The lock lives in `uniqueVia()`'s cache store (a store name) or the default store. A wrapper
 * job (queued mail, notification or listener) is locked under the class it wraps, from its UNIQUE spec.
 */
export class UniqueLock {
  constructor(private readonly cache: CacheManager) {}

  static key(job: Job): string {
    const { name, id } = uniquenessOf(job)
    return `oriel_unique_job:${name}:${id}`
  }

  /**
   * Tries to take the lock. Returns the spec to store on the payload, or undefined when another dispatch holds it.
   * `uniqueFor` of 0 or less (or none) means no expiry, as in Laravel: the Cache lock gets `undefined` seconds, which
   * is Cache's "forever" (a 0-second lock would expire at once and make the job not unique at all).
   */
  async acquire(job: Job): Promise<UniqueLockSpec | undefined> {
    const unique = uniquenessOf(job)
    const uniqueFor = unique.for ?? 0
    const key = `oriel_unique_job:${unique.name}:${unique.id}`
    if (!(await this.store(unique.via).lock(key, uniqueFor > 0 ? uniqueFor : undefined).get())) return undefined
    const spec: UniqueLockSpec = { key, untilProcessing: unique.untilProcessing === true }
    if (unique.via !== undefined) spec.store = unique.via
    return spec
  }

  async release(spec: UniqueLockSpec): Promise<void> {
    await this.store(spec.store).lock(spec.key).forceRelease()
  }

  private store(name: string | undefined): CacheRepository {
    return name === undefined ? this.cache : this.cache.store(name)
  }
}
