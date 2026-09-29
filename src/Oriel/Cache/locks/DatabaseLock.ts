import { setTimeout as sleep } from 'node:timers/promises'
import type { DatabaseConnection, Lock } from '@orieljs/contracts'
import { Str } from '@orieljs/support'
import { LockTimeoutError } from '../errors'
import { insertOrTakeOver } from '../insertOrTakeOver'

// See DatabaseStore.ts: a 10-year TTL from now, not an epoch sentinel — `expiration` is an `integer` column and
// FileStore's 9999999999999 sentinel overflows it on Postgres/MySQL (B8). Matches Laravel's DatabaseStore/DatabaseLock.
const FOREVER_SECONDS = 315360000
const now = (): number => Math.floor(Date.now() / 1000)

interface LockRow {
  key: string
  owner: string
  expiration: number
}

/**
 * Locks use their own `cache_locks` table (not `cache`), like Laravel's DatabaseLock: a `value` column with
 * arbitrary serialized data would make comparing owners awkward, so locks get dedicated `owner`/`expiration`
 * columns instead.
 */
export class DatabaseLock implements Lock {
  private readonly ownerValue: string

  constructor(
    private readonly connection: DatabaseConnection,
    private readonly table: string,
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
    const acquired = await this.acquire()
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
      if (await this.acquire()) break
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
    return this.connection.transaction(async (trx) => {
      const existing = await trx.table<LockRow>(this.table).where('key', this.name).lockForUpdate().first()
      if (!existing || existing.owner !== this.ownerValue) return false
      await trx.table(this.table).where('key', this.name).delete()
      return true
    })
  }

  async forceRelease(): Promise<void> {
    await this.connection.table(this.table).where('key', this.name).delete()
  }

  /**
   * Laravel's DatabaseLock::acquire(): an insert that skips a taken key, and then a conditional update that only takes
   * over an expired lock (no re-entry for the same owner, like RedisLock); see insertOrTakeOver.
   */
  private async acquire(): Promise<boolean> {
    const expiration = this.seconds === undefined ? now() + FOREVER_SECONDS : now() + Math.ceil(this.seconds)
    const row = { key: this.name, owner: this.ownerValue, expiration }
    return insertOrTakeOver(this.connection, this.table, row)
  }
}
