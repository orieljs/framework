import type { MessageBag } from '@orieljs/contracts'

export class MessageBagImpl implements MessageBag {
  // No prototype: a field named `constructor` or `toString` is a key like any other.
  private readonly items: Record<string, string[]> = Object.create(null) as Record<string, string[]>

  add(key: string, message: string): void {
    ;(this.items[key] ??= []).push(message)
  }

  has(key: string): boolean {
    return (this.items[key]?.length ?? 0) > 0
  }

  first(key?: string): string | undefined {
    if (key !== undefined) return this.items[key]?.[0]
    for (const messages of Object.values(this.items)) {
      if (messages[0] !== undefined) return messages[0]
    }
    return undefined
  }

  get(key: string): string[] {
    return this.items[key] ?? []
  }

  all(): string[] {
    return Object.values(this.items).flat()
  }

  isEmpty(): boolean {
    return Object.keys(this.items).length === 0
  }

  count(): number {
    return this.all().length
  }

  toObject(): Record<string, string[]> {
    return structuredClone(this.items)
  }
}
