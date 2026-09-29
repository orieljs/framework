import type { SessionHandler } from '@orieljs/contracts'

/** Laravel's ArraySessionHandler: in-memory sessions (tests, `SESSION_DRIVER=array`). */
export class ArraySessionHandler implements SessionHandler {
  readonly #storage = new Map<string, { data: string; time: number }>()

  constructor(
    private readonly minutes: number,
    private readonly clock: () => number = Date.now,
  ) {}

  async read(id: string): Promise<string> {
    const session = this.#storage.get(id)
    if (session === undefined) return ''
    return session.time >= this.clock() - this.minutes * 60_000 ? session.data : ''
  }

  async write(id: string, data: string): Promise<void> {
    this.#storage.set(id, { data, time: this.clock() })
  }

  async destroy(id: string): Promise<void> {
    this.#storage.delete(id)
  }

  async gc(maxLifetimeSeconds: number): Promise<void> {
    const expiration = this.clock() - maxLifetimeSeconds * 1000
    for (const [id, session] of this.#storage) if (session.time <= expiration) this.#storage.delete(id)
  }

  /** The raw stored payload (for tests and debugging). */
  raw(id: string): string | undefined {
    return this.#storage.get(id)?.data
  }
}
