import type { MessageBag } from '@orieljs/contracts'

/**
 * A MessageBag over one bag of the flashed validation errors (add() changes this bag, not the session). Http flashes
 * `errors: { [bag]: { field: string[] } }`; views read them with `errors().first('email')`.
 */
export class SessionMessageBag implements MessageBag {
  readonly #messages: Record<string, string[]>

  constructor(messages: Record<string, string[]> = {}) {
    this.#messages = { ...messages }
  }

  add(key: string, message: string): void {
    this.#messages[key] = [...this.get(key), message]
  }

  has(key: string): boolean {
    return this.get(key).length > 0
  }

  first(key?: string): string | undefined {
    return key === undefined ? this.all()[0] : this.get(key)[0]
  }

  get(key: string): string[] {
    const messages = Object.hasOwn(this.#messages, key) ? this.#messages[key] : undefined
    return Array.isArray(messages) ? messages.map(String) : []
  }

  all(): string[] {
    return Object.values(this.#messages).flatMap((messages) => (Array.isArray(messages) ? messages.map(String) : []))
  }

  isEmpty(): boolean {
    return this.count() === 0
  }

  count(): number {
    return this.all().length
  }

  toObject(): Record<string, string[]> {
    return Object.fromEntries(Object.keys(this.#messages).map((key) => [key, this.get(key)]))
  }
}

/** The bag named `bag` (default 'default') out of the session's flashed `errors` value. */
export function errorBagFrom(errors: unknown, bag = 'default'): SessionMessageBag {
  if (typeof errors !== 'object' || errors === null) return new SessionMessageBag()
  const messages = (errors as Record<string, unknown>)[bag]
  return new SessionMessageBag(typeof messages === 'object' && messages !== null ? (messages as Record<string, string[]>) : {})
}
