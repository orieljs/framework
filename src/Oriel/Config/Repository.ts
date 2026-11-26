import type { ConfigRepository } from '@orieljs/contracts'
import { Arr, warnProcessWide } from '@orieljs/support'

export class Repository implements ConfigRepository {
  constructor(private readonly items: Record<string, unknown> = {}) {}

  has(key: string): boolean {
    return Arr.has(this.items, key)
  }

  get<T = unknown>(key: string, defaultValue?: T): T {
    return Arr.get(this.items, key, defaultValue)
  }

  set(key: string, value: unknown): void
  set(values: Record<string, unknown>): void
  set(keyOrValues: string | Record<string, unknown>, value?: unknown): void {
    warnProcessWide('config()', "set it in a service provider's boot()")
    const entries = typeof keyOrValues === 'string' ? [[keyOrValues, value] as const] : Object.entries(keyOrValues)
    for (const [k, v] of entries) Arr.set(this.items, k, v)
  }

  push(key: string, value: unknown): void {
    const current = this.get<unknown[]>(key, [])
    this.set(key, [...(Array.isArray(current) ? current : [current]), value])
  }

  all(): Record<string, unknown> {
    return this.items
  }
}
