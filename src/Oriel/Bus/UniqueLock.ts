import type { CacheManager, CacheRepository, Job } from '@orieljs/contracts'
import type { UniqueLockSpec } from './symbols'

interface UniqueMembers {
  uniqueId?: () => unknown
  uniqueFor?: number | (() => number)
  uniqueUntilProcessing?: boolean
  uniqueVia?: () => string | undefined
}

/** Laravel's UniqueLock. The lock lives in `uniqueVia()`'s cache store (a store name) or the default store. */
export class UniqueLock {
  constructor(private readonly cache: CacheManager) {}

  static key(job: Job): string {
    const uniqueId = (job as UniqueMembers).uniqueId?.call(job)
    return `oriel_unique_job:${job.constructor.name}:${uniqueId === undefined || uniqueId === null ? '' : String(uniqueId)}`
  }

  /**
   * Tries to take the lock. Returns the spec to store on the payload, or undefined when another dispatch holds it.
   * `uniqueFor` of 0 or less (or none) means no expiry, as in Laravel: the Cache lock gets `undefined` seconds, which
   * is Cache's "forever" (a 0-second lock would expire at once and make the job not unique at all).
   */
  async acquire(job: Job): Promise<UniqueLockSpec | undefined> {
    const members = job as UniqueMembers
    const uniqueFor = typeof members.uniqueFor === 'function' ? members.uniqueFor.call(job) : (members.uniqueFor ?? 0)
    const store = members.uniqueVia?.call(job)
    const key = UniqueLock.key(job)
    if (!(await this.store(store).lock(key, uniqueFor > 0 ? uniqueFor : undefined).get())) return undefined
    const spec: UniqueLockSpec = { key, untilProcessing: members.uniqueUntilProcessing === true }
    if (store !== undefined) spec.store = store
    return spec
  }

  async release(spec: UniqueLockSpec): Promise<void> {
    await this.store(spec.store).lock(spec.key).forceRelease()
  }

  private store(name: string | undefined): CacheRepository {
    return name === undefined ? this.cache : this.cache.store(name)
  }
}
