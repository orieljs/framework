import { setTimeout as sleep } from 'node:timers/promises'
import type { Lock } from '@orieljs/contracts'
import { Str } from '@orieljs/support'
import { LockTimeoutError } from '../errors'
import type { Store } from '../Store'

/**
 * Backs a Lock with any Store whose add() is atomic (memory, array, file). Shares the store's key space with
 * regular cache entries, exactly like Laravel's CacheLock: `Cache::lock('x')` and `Cache::put('x', ...)` name the
 * same slot on purpose.
 */
export class GenericLock implements Lock {
  private readonly ownerValue: string

  constructor(
    private readonly store: Store,
    private readonly name: string,
    private readonly seconds: number | undefined,
    owner?: string,
    private readonly pollMs = 50,
  ) {
    this.ownerValue = owner ?? Str.random(20)
  }

  owner(): string {
    return this.ownerValue
  }

  async get<T = boolean>(callback?: () => T | Promise<T>): Promise<T | false> {
    const acquired = await this.store.add(this.name, this.ownerValue, this.seconds)
    if (!acquired) return false
    if (!callback) return true as T
    try {
      return await callback()
    } finally {
      await this.release()
    }
  }

  async block<T = boolean>(seconds: number, callback?: () => T | Promise<T>): Promise<T | true> {
    const deadline = Date.now() + seconds * 1000
    for (;;) {
      if (await this.get()) break
      if (Date.now() >= deadline) throw new LockTimeoutError(this.name)
      await sleep(this.pollMs)
    }
    if (!callback) return true
    try {
      return await callback()
    } finally {
      await this.release()
    }
  }

  async release(): Promise<boolean> {
    const current = await this.store.get(this.name)
    if (current !== this.ownerValue) return false
    return this.store.forget(this.name)
  }

  async forceRelease(): Promise<void> {
    await this.store.forget(this.name)
  }
}
