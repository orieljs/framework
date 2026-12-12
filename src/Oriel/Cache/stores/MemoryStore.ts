import { InvalidCacheConfigError } from '../errors'
import { roundTrip } from '../serialize'
import type { Store } from '../Store'

interface Entry {
  value: unknown
  expiresAt: number | undefined
}

/**
 * Backs both the `memory` and `array` drivers: `array` is just a MemoryStore with no `maxItems` bound.
 * A bounded store evicts least-recently-used entries, and that includes held locks (GenericLock keys).
 */
export class MemoryStore implements Store {
  private readonly entries = new Map<string, Entry>()

  constructor(
    private readonly keyPrefix: string = '',
    private readonly maxItems?: number,
  ) {
    if (maxItems !== undefined && !(maxItems >= 1)) {
      throw new InvalidCacheConfigError(`Memory cache maxItems must be at least 1, got [${maxItems}].`)
    }
  }

  private k(key: string): string {
    return this.keyPrefix + key
  }

  /** Reads and, on a hit, re-inserts the entry so Map iteration order tracks recency (a simple LRU). */
  private read(key: string): Entry | undefined {
    const entry = this.entries.get(key)
    if (!entry) return undefined
    if (entry.expiresAt !== undefined && entry.expiresAt <= Date.now()) {
      this.entries.delete(key)
      return undefined
    }
    this.entries.delete(key)
    this.entries.set(key, entry)
    return entry
  }

  private write(key: string, value: unknown, expiresAt: number | undefined): void {
    this.entries.delete(key)
    this.entries.set(key, { value: roundTrip(value), expiresAt })
    if (this.maxItems !== undefined) {
      while (this.entries.size > this.maxItems) {
        const oldest = this.entries.keys().next().value
        if (oldest === undefined) break
        this.entries.delete(oldest)
      }
    }
  }

  async get(key: string): Promise<unknown> {
    return this.read(this.k(key))?.value
  }

  async many(keys: string[]): Promise<Record<string, unknown>> {
    const result: Record<string, unknown> = {}
    for (const key of keys) {
      const entry = this.read(this.k(key))
      if (entry) result[key] = entry.value
    }
    return result
  }

  async touch(key: string, seconds: number): Promise<boolean> {
    const entry = this.read(this.k(key))
    if (entry === undefined) return false
    entry.expiresAt = Date.now() + seconds * 1000
    return true
  }

  async put(key: string, value: unknown, seconds: number): Promise<boolean> {
    this.write(this.k(key), value, Date.now() + seconds * 1000)
    return true
  }

  async putForever(key: string, value: unknown): Promise<boolean> {
    this.write(this.k(key), value, undefined)
    return true
  }

  async add(key: string, value: unknown, seconds?: number): Promise<boolean> {
    const k = this.k(key)
    if (this.read(k) !== undefined) return false
    this.write(k, value, seconds === undefined ? undefined : Date.now() + seconds * 1000)
    return true
  }

  async increment(key: string, by: number): Promise<number> {
    const k = this.k(key)
    const existing = this.read(k)
    const current = typeof existing?.value === 'number' ? existing.value : 0
    const next = current + by
    this.write(k, next, existing?.expiresAt)
    return next
  }

  async decrement(key: string, by: number): Promise<number> {
    return this.increment(key, -by)
  }

  async forget(key: string): Promise<boolean> {
    return this.entries.delete(this.k(key))
  }

  async flush(): Promise<boolean> {
    this.entries.clear()
    return true
  }
}
