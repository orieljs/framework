import { CacheManager, type Job, type QueueJob } from '@orieljs/contracts'
import { inject } from '@orieljs/container'
import { QUEUE_JOB, symbolValue } from '../symbols'

/**
 * Laravel's WithoutOverlapping job middleware: only one job with the same key runs at a time (a cache lock).
 * A job that finds the lock taken is released back onto the queue after `releaseAfter` seconds (default 0), or
 * dropped after dontRelease().
 */
export class WithoutOverlapping {
  releaseAfter: number | undefined
  expiresAfter: number
  prefix = 'oriel-queue-overlap:'
  shareKey = false

  constructor(
    public key: string | number = '',
    releaseAfter: number | undefined = 0,
    expiresAfter = 0,
  ) {
    this.releaseAfter = releaseAfter
    this.expiresAfter = expiresAfter
  }

  releaseAfterSeconds(seconds: number): this {
    this.releaseAfter = seconds
    return this
  }

  dontRelease(): this {
    this.releaseAfter = undefined
    return this
  }

  /** Lock expiry in seconds, so a crashed worker can't hold the lock forever. 0 (the default) = no expiry. */
  expireAfter(seconds: number): this {
    this.expiresAfter = seconds
    return this
  }

  withPrefix(prefix: string): this {
    this.prefix = prefix
    return this
  }

  /** Share the lock across job classes that use the same key. */
  shared(): this {
    this.shareKey = true
    return this
  }

  getLockKey(job: Job): string {
    return this.shareKey ? `${this.prefix}${this.key}` : `${this.prefix}${job.constructor.name}:${this.key}`
  }

  async handle(job: Job, next: (job: Job) => Promise<unknown>): Promise<unknown> {
    const lock = inject(CacheManager).lock(this.getLockKey(job), this.expiresAfter > 0 ? this.expiresAfter : undefined)
    if (await lock.get()) {
      try {
        return await next(job)
      } finally {
        await lock.release()
      }
    }
    if (this.releaseAfter !== undefined) await symbolValue<QueueJob>(job, QUEUE_JOB)?.release(this.releaseAfter)
    return undefined
  }
}
