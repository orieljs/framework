import type { DatabaseConnection, QueryBuilder } from '@orieljs/contracts'
import { insertOrTakeOver } from '../insertOrTakeOver'
import { deserialize, roundTrip, serialize } from '../serialize'
import type { Store } from '../Store'

/**
 * "Forever" here is a 10-year TTL from now, not a fixed epoch sentinel: `expiration` is an `integer` column
 * (Postgres/MySQL `int4`, max 2147483647), and the epoch-millisecond sentinel FileStore uses (9999999999999) overflows
 * it. This is Laravel's own DatabaseStore::forever(), which calls `put(key, value, 315360000)` for the same
 * reason, rather than a magic-number timestamp.
 */
const FOREVER_SECONDS = 315360000

interface CacheRow {
  key: string
  value: string
  expiration: number
}

const now = (): number => Math.floor(Date.now() / 1000)

/** SQLite's "database is locked" (SQLITE_BUSY, SQLITE_BUSY_SNAPSHOT, SQLITE_LOCKED), on better-sqlite3 or bun:sqlite. */
function isSqliteBusy(error: unknown): boolean {
  for (let current: unknown = error; current instanceof Error; current = current.cause) {
    const code = (current as { code?: unknown }).code
    if (typeof code === 'string' && /^SQLITE_(BUSY|LOCKED)/.test(code)) return true
    if (/database (table )?is locked/.test(current.message)) return true
  }
  return false
}

/** Store impl over the `cache` table, resolved through DatabaseManager (never imports @orieljs/database). */
export class DatabaseStore implements Store {
  constructor(
    private readonly connection: DatabaseConnection,
    private readonly table: string,
    private readonly keyPrefix: string = '',
  ) {}

  private k(key: string): string {
    return this.keyPrefix + key
  }

  async get(key: string): Promise<unknown> {
    const k = this.k(key)
    const row = await this.connection.table<CacheRow>(this.table).where('key', k).first()
    if (!row) return undefined
    if (row.expiration <= now()) {
      // Only delete while still expired: another process may have rewritten the key since we read it.
      await this.connection.table(this.table).where('key', k).where('expiration', '<=', now()).delete()
      return undefined
    }
    return deserialize(row.value)
  }

  async many(keys: string[]): Promise<Record<string, unknown>> {
    if (keys.length === 0) return {}
    const prefixed = keys.map((key) => this.k(key))
    const rows = await this.connection.table<CacheRow>(this.table).whereIn('key', prefixed).get()
    const byKey = new Map(rows.all().map((row) => [row.key, row]))
    const time = now()
    const result: Record<string, unknown> = {}
    keys.forEach((key, i) => {
      const row = byKey.get(prefixed[i]!)
      if (row && row.expiration > time) result[key] = deserialize(row.value)
    })
    return result
  }

  async put(key: string, value: unknown, seconds: number): Promise<boolean> {
    return this.write(this.k(key), value, now() + Math.ceil(seconds))
  }

  async putForever(key: string, value: unknown): Promise<boolean> {
    return this.write(this.k(key), value, now() + FOREVER_SECONDS)
  }

  private async write(key: string, value: unknown, expiration: number): Promise<boolean> {
    await this.connection.table(this.table).upsert({ key, value: serialize(roundTrip(value)), expiration }, ['key'])
    return true
  }

  /**
   * Laravel's DatabaseStore::add(): an insert that skips a taken key, and then a conditional update that only takes
   * over an expired row (see insertOrTakeOver). Nothing fails on a taken key, so a caller's transaction stays usable.
   */
  async add(key: string, value: unknown, seconds?: number): Promise<boolean> {
    const k = this.k(key)
    const expiration = seconds === undefined ? now() + FOREVER_SECONDS : now() + Math.ceil(seconds)
    const row = { key: k, value: serialize(roundTrip(value)), expiration }
    return insertOrTakeOver(this.connection, this.table, row)
  }

  async increment(key: string, by: number, attempt = 0, busySince = Date.now()): Promise<number> {
    const k = this.k(key)
    try {
      return await this.connection.transaction(async (trx) => {
        const existing = await trx.table<CacheRow>(this.table).where('key', k).lockForUpdate().first()
        const unexpired = existing !== undefined && existing.expiration > now()
        const current = unexpired ? Number(deserialize(existing!.value)) : 0
        const next = current + by
        const expiration = unexpired ? existing!.expiration : now() + FOREVER_SECONDS
        const row = { key: k, value: serialize(next), expiration }
        if (existing) await trx.table(this.table).where('key', k).update(row)
        else await trx.table(this.table).insert(row)
        return next
      })
    } catch (error) {
      // SQLite shared by several processes: a transaction that read before another process wrote can't write, and SQLite
      // answers "database is locked" at once instead of waiting on its busy timeout. Its read was stale, so the whole
      // transaction runs again, after a short pause, until the busy timeout has passed.
      if (isSqliteBusy(error) && Date.now() - busySince < this.busyTimeout()) {
        await new Promise((resolve) => setTimeout(resolve, 2 + Math.random() * 18))
        return this.increment(key, by, attempt, busySince)
      }
      // Another writer's increment()/put() inserted this key between our lockForUpdate read (which saw no row)
      // and our own insert, or, on MySQL, both reads took gap locks on the missing key and InnoDB rolled our
      // insert back as a deadlock. Unlike add(), we can't just leave the other writer's value alone — Store.ts
      // requires increment() to apply `by` on top of whatever is there — so the whole transaction runs again,
      // this time reading the row the other writer created. Many writers at once can meet again on a rerun, so
      // up to five reruns; after that the error propagates: something other than an insert race is going on.
      if (attempt >= 5) throw error
      return this.increment(key, by, attempt + 1, busySince)
    }
  }

  /** The connection's busy_timeout (ms), 5000 unless it sets one, as a SQLite connection waits by default. */
  private busyTimeout(): number {
    const configured = (this.connection as { getConfig?(): { busy_timeout?: number | null } }).getConfig?.().busy_timeout
    return typeof configured === 'number' ? configured : 5000
  }

  decrement(key: string, by: number): Promise<number> {
    return this.increment(key, -by)
  }

  /** One UPDATE of an unexpired row's expiration, so the value isn't read or written. */
  async touch(key: string, seconds: number): Promise<boolean> {
    const time = now()
    const updated = await this.connection.table(this.table).where('key', this.k(key)).where('expiration', '>', time).update({ expiration: time + Math.ceil(seconds) })
    return updated > 0
  }

  async forget(key: string): Promise<boolean> {
    const deleted = await this.connection.table(this.table).where('key', this.k(key)).delete()
    return deleted > 0
  }

  /**
   * Deletes this store's keys: those starting with its prefix (every row without one). The prefix's `%` and `_` are
   * escaped, so another app's keys in the same table, `appXcache_…` beside `app_cache_…`, stay.
   */
  async flush(): Promise<boolean> {
    if (!this.keyPrefix) {
      await this.connection.table(this.table).delete()
      return true
    }
    // `!` escapes the same way on every driver (SQLite has no default LIKE escape); `key` is reserved in MySQL.
    const column = this.connection.getDriverName() === 'mysql' ? '`key`' : '"key"'
    const pattern = `${this.keyPrefix.replace(/[!%_]/g, (character) => `!${character}`)}%`
    // The contract's builder has no whereRaw(); Oriel's own builder, which every connection's table() returns, does.
    const query = this.connection.table(this.table) as QueryBuilder & { whereRaw(sql: string, bindings: readonly unknown[]): QueryBuilder }
    await query.whereRaw(`${column} like ? escape '!'`, [pattern]).delete()
    return true
  }
}
