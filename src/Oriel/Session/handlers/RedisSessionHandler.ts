import type { SessionHandler } from '@orieljs/contracts'

/** The part of an ioredis client the handler uses (an ioredis `Redis` satisfies it). */
export interface RedisSessionClient {
  get(key: string): Promise<string | null>
  set(key: string, value: string, mode: 'EX', seconds: number): Promise<unknown>
  del(key: string): Promise<number>
}

/**
 * Sessions in Redis with a TTL of `minutes` (Laravel's redis driver, without going through the cache store). `client`
 * is the client, or a function that gives it (a promise of it), asked for at each read and write.
 */
export class RedisSessionHandler implements SessionHandler {
  constructor(
    private readonly client: RedisSessionClient | (() => RedisSessionClient | Promise<RedisSessionClient>),
    private readonly minutes: number,
    private readonly prefix = 'oriel_session:',
  ) {}

  private async redis(): Promise<RedisSessionClient> {
    return typeof this.client === 'function' ? this.client() : this.client
  }

  async read(id: string): Promise<string> {
    return (await (await this.redis()).get(this.prefix + id)) ?? ''
  }

  async write(id: string, data: string): Promise<void> {
    await (await this.redis()).set(this.prefix + id, data, 'EX', Math.max(1, this.minutes * 60))
  }

  async destroy(id: string): Promise<void> {
    await (await this.redis()).del(this.prefix + id)
  }

  /** Redis expires keys itself. */
  async gc(): Promise<void> {}
}
