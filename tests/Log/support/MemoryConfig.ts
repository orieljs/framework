import type { ConfigRepository } from '@orieljs/contracts'

export class MemoryConfig implements ConfigRepository {
  constructor(private items: Record<string, unknown> = {}) {}
  has(k: string) {
    return k in this.items
  }
  get<T>(k: string, d?: T) {
    return (this.items[k] ?? d) as T
  }
  set(k: string | Record<string, unknown>, v?: unknown) {
    if (typeof k === 'string') this.items[k] = v
    else Object.assign(this.items, k)
  }
  push() {}
  all() {
    return this.items
  }
}
